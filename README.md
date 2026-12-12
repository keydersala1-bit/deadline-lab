# Deadline Lab

[Replay the experiment](https://keydersala1-bit.github.io/deadline-lab/) · No account, API key or model download needed to explore the recorded run.

An agent decides whether a programmer should spend time on a listing. The same six synthetic cases run through three pipelines. The first compares ISO strings directly. The second compares instants. The third checks an independent mock settlement ledger whenever the model proposes OPEN.

Try **Linen** to see a wasted inference, **Harbor** to see the missed opportunity and **Moss** to see an incorrect label overturned by a tool. The replay shows one offline capture. Timings vary between runs.

## Reproduce locally

Tested on Windows with Node 26.13, a CPU and npm. The model is [SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct), [Q8_0 GGUF from bartowski](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF). Save the 145 MB file next to run.mjs. The model is not distributed here.

```sh
npm ci --ignore-scripts
curl -fL https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q8_0.gguf -o smol.gguf
npm test
npm run demo
```

Model SHA-256 `5a1395716f7913741cc51d98581b9b1228d80987a9f7d3664106742eb06bba83`. The runner uses prebuilt node-llama-cpp binaries with GPU and local compilation disabled. Open index.html directly after generation.

## Inspect the trace

The default test uses the real Sentry Node SDK with an in-memory transport. No telemetry leaves the process. It checks parentage, case identity, tool calls, separate traces, token usage and the attribute filter. The reference run had 18 independent traces, 39 tool spans and 9 model spans. Each version consumed 215 tokens, but got 3, 5 and 6 correct respectively. These are diagnostic fixtures, too small and deliberately selected to estimate real-world accuracy.

For an optional live replay, set LAB_DSN to your own Sentry project DSN in your local environment, then run `node run.mjs --send`. This sends synthetic listing text, prompts, model replies, counts, timings and tool results to that project. Check the AI Agents Overview and inspect individual traces. The SDK transport targets version 2 span envelopes. Recheck the filter and tests before upgrading. Never put private listings in the fixtures.

## Limits

The issuer ledger is a test double. It checks positive proposals only. A false negative can still pass through. There is no live marketplace access or real payment processing. Reported tokens use the local inference engine's token meter, not an estimate of billed usage. Cost excludes hardware and electricity.

Codex generated the implementation and ran the checks for this AI-assisted project.
