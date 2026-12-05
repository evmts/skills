import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const promptCheck = CiJob.make("gardening-prompt", {
  steps: [
    {
      name: "verify-prompt",
      run: "test -s .smithers/prompts/gardening.md && head -n 5 .smithers/prompts/gardening.md",
      timeoutSeconds: 60,
    },
    {
      name: "verify-manifest",
      run: "node -e 'const fs = require(\"node:fs\"); const m = JSON.parse(fs.readFileSync(\".smithers/factory.json\", \"utf8\")); if (m.apiVersion !== 1 || !Array.isArray(m.contributes?.triggers)) process.exit(1); console.log(\"triggers:\", m.contributes.triggers.length)'",
      timeoutSeconds: 60,
    },
  ],
})

const skillsValidation = CiJob.make("skills-validation", {
  steps: [
    {
      name: "validator-unit-tests",
      run: "node --test scripts/validate-skills.test.mjs",
      timeoutSeconds: 120,
    },
    {
      name: "validate-skills-and-urls",
      run: "node scripts/validate-skills.mjs --check-urls",
      timeoutSeconds: 180,
    },
  ],
})

export default Flow.make("gardening", {
  description:
    "Daily repository gardening for evmts/skills: prompt hygiene, validator unit tests, skill frontmatter checks, and live URL verification.",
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
    promptCheck: CiJob.Result,
    skillsValidation: CiJob.Result,
  }),
  body: (target) =>
    Node.all({
      promptCheck: promptCheck.call(target),
      skillsValidation: skillsValidation.call(target),
    }),
})
