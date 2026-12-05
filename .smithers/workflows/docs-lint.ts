import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const validatorUnitTests = CiJob.make("validator-unit-tests", {
  steps: [
    {
      name: "run-unit-tests",
      run: "node --test scripts/validate-skills.test.mjs",
      timeoutSeconds: 120,
    },
  ],
})

const docsUrlAndApiParity = CiJob.make("docs-url-and-api-parity", {
  steps: [
    {
      name: "validate-skills-live-urls",
      run: "node scripts/validate-skills.mjs --check-urls",
      timeoutSeconds: 180,
    },
    {
      name: "check-voltaire-npm-export-parity",
      run: "node -e 'Promise.all([fetch(\"https://registry.npmjs.org/@tevm/voltaire/latest\").then((r) => { if (!r.ok) throw new Error(\"npm @tevm/voltaire HTTP \" + r.status); return r.json(); }), fetch(\"https://registry.npmjs.org/voltaire-effect/latest\").then((r) => { if (!r.ok) throw new Error(\"npm voltaire-effect HTTP \" + r.status); return r.json(); })]).then(([v, ve]) => { const ex = Object.keys(v.exports || {}); const required = [\"./Uint\", \"./Bytes\", \"./Hash\", \"./EIP712\", \"./Denomination\", \"./HDWallet\", \"./SHA256\", \"./KZG\", \"./BN254\", \"./block\", \"./wasm\", \"./native\"]; const missing = required.filter((k) => !ex.includes(k)); console.log(\"@tevm/voltaire@\" + v.version, \"exports:\", ex.length, \"voltaire-effect@\" + ve.version); if (missing.length) { console.error(\"Missing documented @tevm/voltaire exports:\", missing); process.exit(1); } }).catch((err) => { console.error(err); process.exit(1); });'",
      timeoutSeconds: 120,
    },
  ],
})

export default Flow.make("docs-lint", {
  description:
    "Daily docs, URL, and API parity lint for evmts/skills: runs validate-skills.test.mjs, validate-skills.mjs --check-urls, and checks @tevm/voltaire npm export parity.",
  capabilities: ["sandbox:job"],
  modelInvocable: true,
  payload: {
    run: Schema.String,
    repo: Schema.String,
    sha: Schema.String,
    ref: Schema.String,
    event: Schema.String,
  },
  success: Schema.Struct({
    validatorUnitTests: CiJob.Result,
    docsUrlAndApiParity: CiJob.Result,
  }),
  body: (target) =>
    Node.all({
      validatorUnitTests: validatorUnitTests.call(target),
      docsUrlAndApiParity: docsUrlAndApiParity.call(target),
    }),
})
