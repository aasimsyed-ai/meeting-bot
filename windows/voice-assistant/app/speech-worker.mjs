import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
//#region src/main/transcription/engine.ts
var SAMPLE_RATE = 16e3;
var VAD_WINDOW = 512;
var MIN_EMBED_SAMPLES = SAMPLE_RATE * .8;
/** Online threshold for live labels (cosine similarity to a voice profile). */
var SAME_SPEAKER = .72;
/** Final end-of-meeting clustering threshold (average linkage). */
var FINAL_SAME_SPEAKER = .75;
var MAX_FINAL_SEGMENTS = 400;
var MAX_SPEAKERS = 12;
/**
* Audio kept around each speech segment. Voice detection cuts right at its speech
* boundaries, which drops quiet first syllables ("I'll up-date") and final words.
* A quarter second each side cannot reach the next segment, because a segment only
* ends after half a second of silence.
*/
var PAD = Math.round(SAMPLE_RATE * .25);
/** Recent audio per channel, so padding can be taken from before a segment. */
var HISTORY = SAMPLE_RATE * 60;
async function loadSherpa() {
	const mod = await import("sherpa-onnx-node");
	return mod.default ?? mod;
}
function cosine(a, b) {
	let d = 0;
	let na = 0;
	let nb = 0;
	for (let i = 0; i < a.length; i++) {
		d += a[i] * b[i];
		na += a[i] * a[i];
		nb += b[i] * b[i];
	}
	return d / (Math.sqrt(na * nb) + 1e-9);
}
/** Speech that the recognizer sometimes produces for noise or silence. */
var NOISE_ONLY = /^[\s.,!?'"-]*$|^(?:um+|uh+|hmm+|mm+|ah+)[.!?]*$/i;
/**
* On-device speech: voice activity detection per channel, offline
* recognition per speech segment, and speaker labels from online clustering
* of speaker embeddings on the meeting-audio channel.
*/
var SpeechEngine = class SpeechEngine {
	sherpa;
	paths;
	recognizer;
	embedder;
	numThreads;
	channels = /* @__PURE__ */ new Map();
	speakers = [];
	lastSpeaker = null;
	/** Every meeting-audio segment with its voice embedding, for the final pass. */
	voices = [];
	constructor(sherpa, paths, recognizer, embedder, numThreads) {
		this.sherpa = sherpa;
		this.paths = paths;
		this.recognizer = recognizer;
		this.embedder = embedder;
		this.numThreads = numThreads;
	}
	static async create(paths, opts = {}) {
		const sherpa = opts.sherpa ?? await loadSherpa();
		const numThreads = opts.numThreads ?? 2;
		const d = paths.asrDir;
		const modelConfig = paths.engine === "moonshine" ? {
			moonshine: {
				preprocessor: join(d, "preprocess.onnx"),
				encoder: join(d, "encode.int8.onnx"),
				uncachedDecoder: join(d, "uncached_decode.int8.onnx"),
				cachedDecoder: join(d, "cached_decode.int8.onnx")
			},
			tokens: join(d, "tokens.txt")
		} : {
			transducer: {
				encoder: join(d, "encoder.int8.onnx"),
				decoder: join(d, "decoder.int8.onnx"),
				joiner: join(d, "joiner.int8.onnx")
			},
			modelType: "nemo_transducer",
			tokens: join(d, "tokens.txt")
		};
		const recognizer = new sherpa.OfflineRecognizer({
			featConfig: {
				sampleRate: SAMPLE_RATE,
				featureDim: 80
			},
			modelConfig: {
				...modelConfig,
				numThreads,
				provider: "cpu",
				debug: 0
			}
		});
		const embedder = opts.speakerLabels === false ? null : new sherpa.SpeakerEmbeddingExtractor({
			model: paths.speaker,
			numThreads: 1,
			provider: "cpu",
			debug: 0
		});
		return new SpeechEngine(sherpa, paths, recognizer, embedder, numThreads);
	}
	channel(name) {
		let ch = this.channels.get(name);
		if (!ch) {
			ch = {
				vad: new this.sherpa.Vad({
					sileroVad: {
						model: this.paths.vad,
						threshold: .5,
						minSpeechDuration: .25,
						minSilenceDuration: .5,
						maxSpeechDuration: 20,
						windowSize: VAD_WINDOW
					},
					sampleRate: SAMPLE_RATE,
					numThreads: 1,
					provider: "cpu",
					debug: false
				}, 120),
				carry: /* @__PURE__ */ new Float32Array(0),
				history: new Float32Array(HISTORY),
				total: 0
			};
			this.channels.set(name, ch);
		}
		return ch;
	}
	/** Feed 16 kHz mono audio; returns any segments that finished. */
	push(channel, samples) {
		const ch = this.channel(channel);
		const all = new Float32Array(ch.carry.length + samples.length);
		all.set(ch.carry);
		all.set(samples, ch.carry.length);
		let i = 0;
		for (; i + VAD_WINDOW <= all.length; i += VAD_WINDOW) this.accept(ch, all.subarray(i, i + VAD_WINDOW));
		ch.carry = all.slice(i);
		return this.drain(channel, ch);
	}
	/** Finish any speech still buffered (end of meeting or pause). */
	flush() {
		const out = [];
		for (const [name, ch] of this.channels) {
			if (ch.carry.length) {
				const padded = new Float32Array(VAD_WINDOW);
				padded.set(ch.carry);
				this.accept(ch, padded);
				ch.carry = /* @__PURE__ */ new Float32Array(0);
			}
			ch.vad.flush();
			out.push(...this.drain(name, ch));
		}
		return out.sort((a, b) => a.startMs - b.startMs);
	}
	accept(ch, window) {
		ch.vad.acceptWaveform(window);
		for (let k = 0; k < window.length; k++) ch.history[(ch.total + k) % HISTORY] = window[k];
		ch.total += window.length;
	}
	/** The segment with PAD samples either side, from recent audio when still available. */
	padded(ch, start, samples) {
		const from = Math.max(0, start - PAD, ch.total - HISTORY);
		const to = Math.min(ch.total, start + samples.length + PAD);
		if (from > start || to < start + samples.length) return samples;
		const out = new Float32Array(to - from);
		for (let k = 0; k < out.length; k++) out[k] = ch.history[(from + k) % HISTORY];
		return out;
	}
	drain(channel, ch) {
		const out = [];
		while (!ch.vad.isEmpty()) {
			const seg = ch.vad.front(false);
			ch.vad.pop();
			const text = this.recognize(this.padded(ch, seg.start, seg.samples));
			if (!text || NOISE_ONLY.test(text)) continue;
			const startMs = Math.round(seg.start / SAMPLE_RATE * 1e3);
			out.push({
				channel,
				startMs,
				endMs: Math.round((seg.start + seg.samples.length) / SAMPLE_RATE * 1e3),
				text,
				speakerKey: channel === "mic" ? "mic" : this.identify(seg.samples, startMs)
			});
		}
		return out;
	}
	recognize(samples) {
		const stream = this.recognizer.createStream();
		stream.acceptWaveform({
			samples,
			sampleRate: SAMPLE_RATE
		});
		this.recognizer.decode(stream);
		return this.recognizer.getResult(stream).text.trim();
	}
	embed(samples) {
		const stream = this.embedder.createStream();
		stream.acceptWaveform({
			samples,
			sampleRate: SAMPLE_RATE
		});
		stream.inputFinished();
		return this.embedder.compute(stream, false);
	}
	/** Assign a live "spk-N" key by comparing a voice embedding with known voices. */
	identify(samples, startMs = 0) {
		if (!this.embedder) return "spk-1";
		if (samples.length < MIN_EMBED_SAMPLES) {
			this.voices.push({
				startMs,
				samples: samples.length,
				emb: null
			});
			return this.lastSpeaker ?? this.newSpeaker(null);
		}
		const emb = this.embed(samples);
		this.voices.push({
			startMs,
			samples: samples.length,
			emb
		});
		let best = null;
		let bestScore = -1;
		for (const s of this.speakers) {
			const score = cosine(s.centroid, emb);
			if (score > bestScore) {
				bestScore = score;
				best = s;
			}
		}
		if (best && (bestScore >= SAME_SPEAKER || this.speakers.length >= MAX_SPEAKERS)) {
			for (let i = 0; i < best.centroid.length; i++) best.centroid[i] = (best.centroid[i] * best.count + emb[i]) / (best.count + 1);
			best.count++;
			this.lastSpeaker = best.key;
			return best.key;
		}
		const placeholder = this.speakers.find((s) => s.count === 0);
		if (placeholder) {
			placeholder.centroid = Float32Array.from(emb);
			placeholder.count = 1;
			this.lastSpeaker = placeholder.key;
			return placeholder.key;
		}
		return this.newSpeaker(emb);
	}
	newSpeaker(emb) {
		const key = `spk-${this.speakers.length + 1}`;
		if (emb) this.speakers.push({
			key,
			centroid: Float32Array.from(emb),
			count: 1
		});
		else this.speakers.push({
			key,
			centroid: new Float32Array(this.embedder?.dim ?? 256),
			count: 0
		});
		this.lastSpeaker = key;
		return key;
	}
	/**
	* Final speaker labels for the whole meeting: average-linkage clustering of
	* all voice embeddings, which is more reliable than live assignment.
	* Short segments take the label of the segment before them.
	*/
	finalizeSpeakers(threshold = FINAL_SAME_SPEAKER) {
		if (!this.embedder || this.voices.length === 0) return [];
		const ordered = [...this.voices].sort((a, b) => a.startMs - b.startMs);
		const withEmb = ordered.filter((v) => v.emb).sort((a, b) => b.samples - a.samples);
		const core = withEmb.slice(0, MAX_FINAL_SEGMENTS);
		const n = core.length;
		const sim = core.map((a) => core.map((b) => cosine(a.emb, b.emb)));
		let clusters = core.map((_, i) => ({
			members: [i],
			alive: true
		}));
		for (;;) {
			let best = -Infinity;
			let bi = -1;
			let bj = -1;
			for (let i = 0; i < n; i++) {
				if (!clusters[i].alive) continue;
				for (let j = i + 1; j < n; j++) if (clusters[j].alive && sim[i][j] > best) {
					best = sim[i][j];
					bi = i;
					bj = j;
				}
			}
			if (bi < 0 || best < threshold) break;
			const a = clusters[bi];
			const b = clusters[bj];
			for (let k = 0; k < n; k++) {
				if (k === bi || k === bj || !clusters[k].alive) continue;
				const v = (a.members.length * sim[bi][k] + b.members.length * sim[bj][k]) / (a.members.length + b.members.length);
				sim[bi][k] = v;
				sim[k][bi] = v;
			}
			a.members.push(...b.members);
			b.alive = false;
		}
		clusters = clusters.filter((c) => c.alive);
		const clusterOf = /* @__PURE__ */ new Map();
		clusters.forEach((c, ci) => c.members.forEach((m) => clusterOf.set(core[m], ci)));
		const centroids = clusters.map((c) => {
			const v = new Float32Array(core[0].emb.length);
			for (const m of c.members) for (let d = 0; d < v.length; d++) v[d] += core[m].emb[d] / c.members.length;
			return v;
		});
		for (const v of withEmb.slice(MAX_FINAL_SEGMENTS)) {
			let best = 0;
			let bestScore = -Infinity;
			centroids.forEach((c, ci) => {
				const sc = cosine(c, v.emb);
				if (sc > bestScore) {
					bestScore = sc;
					best = ci;
				}
			});
			clusterOf.set(v, best);
		}
		const keyOf = /* @__PURE__ */ new Map();
		let prev = null;
		return ordered.map((v) => {
			const c = clusterOf.get(v);
			let key;
			if (c === void 0) key = prev ?? "spk-1";
			else {
				if (!keyOf.has(c)) keyOf.set(c, `spk-${keyOf.size + 1}`);
				key = keyOf.get(c);
			}
			prev = key;
			return {
				startMs: v.startMs,
				speakerKey: key
			};
		});
	}
	get threads() {
		return this.numThreads;
	}
};
//#endregion
//#region src/lite/sherpa-wasm.ts
/**
* The speech engine as WebAssembly, in the shape the app's own engine expects. It has no program
* files of its own, so Windows has nothing unsigned to block.
*/
function wasmSherpa() {
	const wasm = createRequire(import.meta.url)("./sherpa/index.js");
	class Vad {
		vad;
		constructor(config, seconds) {
			this.vad = wasm.createVad({
				...config,
				bufferSizeInSeconds: seconds
			});
		}
		acceptWaveform = (s) => this.vad.acceptWaveform(s);
		isEmpty = () => this.vad.isEmpty();
		front = () => this.vad.front();
		pop = () => this.vad.pop();
		flush = () => this.vad.flush();
	}
	class OfflineRecognizer {
		rec;
		constructor(config) {
			const c = config;
			this.rec = wasm.createOfflineRecognizer({
				...c,
				modelConfig: {
					...c.modelConfig,
					numThreads: 1
				}
			});
		}
		createStream() {
			const stream = this.rec.createStream();
			return {
				stream,
				acceptWaveform: (a) => stream.acceptWaveform(a.sampleRate, a.samples)
			};
		}
		decode = (s) => this.rec.decode(s.stream);
		getResult(s) {
			const r = this.rec.getResult(s.stream);
			s.stream.free();
			return r;
		}
	}
	return {
		Vad,
		OfflineRecognizer
	};
}
//#endregion
//#region src/lite/speech-worker.ts
var port = parentPort;
var send = (m) => port.postMessage(m);
var engine = await SpeechEngine.create(workerData, {
	speakerLabels: false,
	numThreads: 1,
	sherpa: wasmSherpa()
});
port.on("message", (m) => {
	const segments = m.type === "audio" ? engine.push("mic", m.samples) : engine.flush();
	for (const s of segments) send({
		type: "text",
		text: s.text
	});
	if (m.type === "flush") send({
		type: "flushed",
		id: m.id
	});
});
send({ type: "ready" });
//#endregion
export {};
