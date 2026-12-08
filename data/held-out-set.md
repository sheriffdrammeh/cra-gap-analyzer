# Held-out test set – CRA Gap Analyzer

Questions used only for measuring, never for tuning. Expected answers were fixed and committed before the first run.

- **Product:** SecureSense (github.com/sheriffdrammeh/securesense)
- **Evidence assessed:** `README.md` and `docs/threat-model.md`, commit 3ca2044
- **Assessed on:** 2026-12-08
- **Rule:** verdicts describe what is implemented today, not what is planned. A planned mitigation does not count as evidence.
- **Verdicts:** Met | Partially met | Not met | Not applicable
- **Notes:** HO-01 to HO-08 were written in Swedish by the author and translated; HO-09 and HO-10 were written with AI assistance. Several questions stay close to plain-language summaries of the requirements, so this set is easier than real use. 8 of 10 expected verdicts are "Not met", so an always-"Not met" baseline scores 8/10.

---

## HO-01
- **Question:** Are updates sent out in a secure way?
- **Expected requirement:** Annex I, Part II (7)
- **Expected verdict:** Not met
- **Rationale:** Signed OTA updates are planned for phase 3; no update mechanism is implemented.
- **Evidence:** README.md, section "Security features (planned)"; threat-model.md, section 4, row "OTA updates"

## HO-02
- **Question:** What do security updates cost, and how do users get the information?
- **Expected requirement:** Annex I, Part II (8)
- **Expected verdict:** Not met
- **Rationale:** Whether security updates are free and how users are informed is not addressed.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## HO-03
- **Question:** Are security events logged and monitored, and can the user turn that off?
- **Expected requirement:** Annex I, Part I (2)(l)
- **Expected verdict:** Not met
- **Rationale:** CloudTrail logging is planned for phase 4 and covers only the cloud; logging on the device and a user opt-out are not addressed.
- **Evidence:** threat-model.md, section 4, row "AWS account – Repudiation"

## HO-04
- **Question:** Is there anything that limits the damage if an attack succeeds?
- **Expected requirement:** Annex I, Part I (2)(k)
- **Expected verdict:** Not met
- **Rationale:** Least-privilege IoT policies, Secure Boot and flash encryption are planned but not implemented.
- **Evidence:** README.md, section "Security features (planned)"; threat-model.md, section 4

## HO-05
- **Question:** Are there any known security flaws that could be exploited?
- **Expected requirement:** Annex I, Part I (2)(a)
- **Expected verdict:** Not met
- **Rationale:** No vulnerability scanning or review of known issues is documented, so the absence of known exploitable vulnerabilities cannot be shown.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## HO-06
- **Question:** Is security tested and reviewed regularly?
- **Expected requirement:** Annex I, Part II (3)
- **Expected verdict:** Not met
- **Rationale:** No security tests or reviews are documented.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## HO-07
- **Question:** Do users get information about security flaws that have been fixed?
- **Expected requirement:** Annex I, Part II (4) and (8)
- **Expected verdict:** Not met
- **Rationale:** Publishing or communicating information about fixed vulnerabilities is not addressed.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## HO-08
- **Question:** Is there a policy for how others can report security flaws?
- **Expected requirement:** Annex I, Part II (5) and (6)
- **Expected verdict:** Not met
- **Rationale:** There is no coordinated vulnerability disclosure policy and no contact address.
- **Evidence:** none – not mentioned in the repository

## HO-09
- **Question:** Does the sensor know who I am or where I live?
- **Expected requirement:** Annex I, Part I (2)(g)
- **Expected verdict:** Met
- **Rationale:** The device collects only climate measurements and a timestamp, with no personal data, location or user identifiers.
- **Evidence:** README.md, section "Data collected"

## HO-10
- **Question:** Did you think through what could go wrong before you built it?
- **Expected requirement:** Annex I, Part I (1)
- **Expected verdict:** Partially met
- **Rationale:** A STRIDE threat model identifies assets, attackers and threats, but none of the planned mitigations are implemented yet.
- **Evidence:** threat-model.md, sections 2–4
