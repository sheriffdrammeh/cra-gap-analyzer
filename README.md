# CRA Gap Analyzer

A tool that checks a connected product's documentation against the essential requirements of the EU Cyber Resilience Act (Annex I) and reports which are met, with a source citation for every answer.

## How it works

```mermaid
flowchart LR
    Q[Question] --> R[LLM rewrite<br/>claude-haiku-5-5]
    R --> E[Local embeddings<br/>bge-small-en-v1.5]
    E --> S[pgvector search<br/>top 5]
    S --> A[Assessment<br/>claude-sonnet-5-5]
    A --> V[Validation in code]
    V --> O[Verdict + citation + quote]
```

**Question.** A plain-English question about the product, for example "Can firmware vulnerabilities be fixed through security updates?"

**LLM rewrite.** claude-haiku-5-5 rewrites the question in the vocabulary of the regulation. It helps most with acronyms and everyday wording, for example "Is there an SBOM?" becomes "software bill of materials" and "floods it with messages" becomes "denial-of-service". In the golden set, rewriting moved the hard questions from MRR 0.542 to 0.833.

**Local embeddings.** The rewritten question is turned into a vector with bge-small-en-v1.5. The model runs locally, so no text leaves the machine at this step. The Annex I requirements are embedded the same way when they are loaded.

**pgvector search.** PostgreSQL with pgvector returns the 5 requirements closest to the question. These are the only candidates the assessor may choose from.

**Assessment.** claude-sonnet-5-5 receives the question, the 5 candidates and the product's evidence files. It picks one requirement, gives a verdict (Met, Partially met, Not met, Not applicable), a one-sentence rationale and a quote from the evidence.

**Validation in code.** The answer is checked against the inputs before it is accepted. Failures are recorded as flags, not hidden.

**Verdict.** The output is the verdict, the requirement's citation (for example "Annex I, Part I (2)(c)") and the quote with the file it came from.

## Guarding against hallucination

- **The cited requirement must be one of the retrieved candidates.** If the model cites anything else, the answer is flagged `invalid_citation`.
- **The quote must appear verbatim in the evidence.** Code checks the quote against the named file. Only whitespace is normalised. A quote that is not found is flagged `ungrounded_quote`.
- **Planned mitigations do not count as evidence.** The prompt tells the model to judge only what is implemented today. A roadmap item is treated as not implemented. The golden set follows the same rule.
- **The assessor never sees the golden set's answers.** It gets only the question. The expected requirement, verdict and rationale are used afterwards, for scoring.

## Evaluation

The golden set (`data/golden-set.md`) has 18 hand-labelled questions about one product, SecureSense. Each has an expected requirement and an expected verdict.

Evidence: data/evidence/securesense/ (README.md and threat-model.md), copied from github.com/sheriffdrammeh/securesense at commit 3ca2044.

Numbers are taken from the JSON files in `eval/results/`, shown to three decimals.

**Retrieval** (is the expected requirement in the top results?)

| Run | File | Hit@1 | Hit@5 | MRR |
|---|---|---|---|---|
| Baseline: embeddings only | `retrieval-2026-12-07.json` | 0.722 (13/18) | 0.833 (15/18) | 0.750 |
| + cross-encoder re-ranking (bge-reranker-base, 10 candidates) | `retrieval-rerank-2026-12-07.json` | 0.667 (12/18) | 0.778 (14/18) | 0.708 |
| + LLM rewrite (claude-haiku-5-5) | `retrieval-rewrite-2026-12-07.json` | 0.833 (15/18) | 0.944 (17/18) | 0.875 |

Re-ranking made every metric worse, so it is off by default (`--rerank` to try it).

**Assessment** (rewrite + top 5 + claude-sonnet-5-5)

| Run | File | Requirement correct | Verdict correct | Grounded quotes |
|---|---|---|---|---|
| First run (commit 2a126d5) | `assess-2026-12-07.json`, earlier version | 0.944 (17/18) | 0.889 (16/18) | 11/11 |
| After making the SecureSense README honest (commit ef4441b) | `assess-2026-12-07.json` | 0.944 (17/18) | 1.000 (18/18) | 12/12 |

Both errors in the first run came from the product's documentation, not the tool. The SecureSense README listed planned security features in the present tense, so the assessor treated signed OTA updates as partly in place. Its data collection was also never stated explicitly. I fixed the README (marked features as planned, documented the collected data) instead of changing the expected answers, then re-ran the assessment.

The first run is kept in git history; the file was overwritten by the second run. When the expected requirement was retrieved, the assessor picked it every time (1.000).

### Held-out test set

The 10 questions in `data/held-out-set.md` were written after the tool had been tuned on the golden set. Their expected answers were committed in 56c05ca, before the first run. Same pipeline and evidence as above; results in `eval/results/assess-held-out-set-2026-12-08.json`.

| Metric | Result |
|---|---|
| Verdict correct | 10/10 |
| Requirement correct | 9/10 (9/9 when retrieved) |
| Grounded quotes | 7/7 |
| Baseline: always "Not met" | 8/10 |

HO-04 (Part I (2)(k)) was never retrieved, just like GS-18 (Part I (2)(i)) in the golden set. Both requirements describe consequences rather than a concrete feature.

Limitations:

- Only 10 questions.
- Several questions are close to plain-language summaries of the requirements, which makes retrieval easier.
- Only two positive cases (one "Met", one "Partially met"); the rest are "Not met".
- The labels were set by the same person who wrote the golden set.

### Limitations

- The 18 questions were written by one person.
- The first 12 questions borrowed the regulation's wording, which makes retrieval easier than real use.
- 16 of 18 expected verdicts are "Not met". A baseline that always answers "Not met" scores 16/18, the same as the first assessment run.
- The two assessment errors were fixed, then measured again on the same questions. The 18/18 is therefore not an unbiased score.
- Some grounded quotes are generic. For example, "None of these are implemented yet:" is verbatim, but it does not point to the specific feature.
- GS-18 is never retrieved in the top 5, so the assessor cannot cite the right requirement for it.

A held-out test set was added afterwards; see "Held-out test set" above.

## Security practices

- **Parameterised SQL.** Every query passes values as parameters (`$1`, `$2`), never by string concatenation.
- **Transactions.** Loading and embedding requirements run inside a transaction, so a failure leaves no half-written data.
- **Secrets only in `.env`.** `.env` and `.env.*` are ignored by git (except `.env.example`).
- **Database bound to 127.0.0.1.** The Postgres port is not exposed to the network.
- **HTTP API bound to 127.0.0.1 by default.** `LISTEN_HOST` sets the listen address. A local run is not reachable from the network. The Docker image sets `LISTEN_HOST=0.0.0.0`, because Docker can only forward a published port to a server listening on the container's network interface. `docker-compose.prod.yml` publishes the port on the host's 127.0.0.1 only, for nginx. Docker-published ports bypass ufw, so that prefix is what keeps the API private.
- **gitleaks pre-commit hook.** Staged changes are scanned for secrets before each commit.
- **Short-lived API key.** The Anthropic API key used for development is short-lived.

### Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`. It has read-only permissions and uses no secrets.

- **Type check and tests.** `npm run build` and `npm test` on Node 22, the same version as the Docker image.
- **Web UI build and tests.** The same in `web/`, after `npm ci --ignore-scripts`.
- **Secret scan.** gitleaks scans the full git history, as a backstop to the pre-commit hook.
- **Docker build.** The production image must build. Nothing is pushed.
- **SBOM.** A CycloneDX SBOM of the production dependencies is uploaded as a workflow artifact. The CRA asks for one.
- **Pinned actions.** Third-party actions are pinned to commit SHAs. Dependabot opens weekly update PRs for npm packages and actions.

Vulnerability reports: see [SECURITY.md](SECURITY.md).

### AWS deployment

- The same Ansible playbooks were also run against an AWS EC2 instance (t4g.small, Graviton) provisioned with Terraform (`infra/terraform`).
- **TLS.** Let's Encrypt certificate via HTTP-01; renewal tested with `certbot --dry-run`.
- **Locked down.** SSH open only to one admin IP, IMDSv2 required, encrypted root volume. `/api/assess` is disabled on AWS: there is no Anthropic API key on that server.
- **Verified, then destroyed.** Idempotent runs and external port checks passed, then the instance was removed with `terraform destroy`. It is not running now.
- Steps: see [infra/README.md](infra/README.md).

## Built with AI assistance

- The code was written with Claude Code, from precise prompts.
- I designed the database schema and the golden set.
- I reviewed every change for parameterised SQL, transactions, secret handling and scope.
- No broad permissions were granted to the AI tool.

## Run it locally

Prerequisites: Node 22 and Docker.

Create a `.env` file in the project root with two variables: `ANTHROPIC_API_KEY` and `POSTGRES_PASSWORD`. Never commit it.

```sh
docker compose up -d     # start Postgres with pgvector
npm install
npm run ingest           # create the table and load CRA Annex I
npm run embed            # embed the requirements locally
npm run search -- "Can firmware vulnerabilities be fixed through security updates?"
npm run eval             # retrieval evaluation, embeddings only
npm run eval:rewrite     # retrieval evaluation with LLM rewrite
npm run eval:assess      # full pipeline: rewrite, retrieval, assessment
```

`npm run search` also accepts `--rewrite` and `--rerank`. The rewrite and assessment steps need `ANTHROPIC_API_KEY`; their answers are cached in `eval/cache/`.

## MCP server

The analyzer can also be used by an AI assistant, such as Claude Code, as a set of tools. It speaks the Model Context Protocol (MCP) over stdio: the assistant starts the server as a local process and talks to it through standard input and output.

Tools:

- **`search_requirements`** finds the CRA Annex I requirements closest to a question or topic.
- **`get_requirement`** returns the full text of one requirement by its exact citation.
- **`assess_product`** judges whether SecureSense meets the requirement a question is about, with a verdict, citation and quote. It calls the Anthropic API, which is paid.

Add it to Claude Code (both paths must be absolute):

```sh
claude mcp add --transport stdio cra-gap-analyzer -- <absolute path to node_modules/.bin/tsx> <absolute path to src/mcp-server.ts>
```

Safeguards:

- **Input validation with zod, with limits.** A question is at most 500 characters, `k` is at most 10, a citation is at most 60 characters.
- **No tool accepts a file path, SQL or a model name.**
- **Logs go only to stderr.** stdout is reserved for the protocol.
- **Parameterised SQL.** Tested with a SQL injection payload; the table was unchanged afterwards.

Example: the question "does SecureSense meet the CRA requirement about security updates?" returned **Not met** for Annex I, Part II (7).

## Web UI

A small browser interface in `web/` to search CRA requirements and read them, for people who do not use curl or an AI assistant. It is a separate package (Vite, React, TypeScript) with its own lockfile.

- **Read-only.** It calls only the two public routes, `GET /api/search` and `GET /api/requirement`. It never calls `/api/assess` and holds no tokens or keys.
- **Rank, not score.** Results show their rank (1 to 5). The similarity score is not shown: cosine similarity is not a confidence score.
- **Plain error messages.** Too many requests (HTTP 429), service unavailable, not found and server errors each get their own message.
- **Same origin.** In development the Vite server forwards `/api` to the HTTP API on port 3000, so the API needs no CORS settings. The Vite server listens on 127.0.0.1 only.

Run it, with the database set up as in [Run it locally](#run-it-locally), in two terminals:

```sh
npm run build && npm run start:http   # terminal 1: the HTTP API on port 3000

cd web                                # terminal 2: the web UI
npm ci --ignore-scripts               # exactly the locked versions, as in CI
npm run dev                           # open http://127.0.0.1:5173
```

`npm test` in `web/` runs the UI tests. `fetch` is mocked, so they need neither the API nor a network.

All requests from the dev server reach the API from the same address, so they share one rate limit: 30 requests per minute. The UI is for local use for now: the production setup does not serve `web/dist` yet.

## Project status and next steps

The pipeline works end to end on one product and a small golden set. Next:

1. **Deployment.** Run it as a hosted service instead of only on a local machine.
