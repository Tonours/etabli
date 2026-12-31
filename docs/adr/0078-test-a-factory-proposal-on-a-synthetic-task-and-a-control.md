---
status: accepted
date: 2026-12-31
tags: [factory, evals]
affected_components: [agent-evals, scripts/factory-study]
---

# Test a factory proposal on a synthetic task and a control

A trace describes a failure but can contain private text and instructions. Etabli selects a synthetic task from the metric, pairs it with an independent control and keeps the judges at the trusted baseline. This loses incident detail, so the owner still checks the repository and measures the effect in Fleet.

Review on 2027-03-31 and retire this experiment if no improvement used it.
