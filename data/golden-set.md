# Golden set – CRA Gap Analyzer

Hand-labelled answers used to evaluate the analyzer. Each entry is a question about the product, the requirement the analyzer is expected to retrieve, and the verdict it is expected to give.

- **Product:** SecureSense (github.com/sheriffdrammeh/securesense)
- **Evidence assessed:** `README.md` and `docs/threat-model.md` (threat model v0), commit f3520e0
- **Assessed on:** 2026-12-04
- **Rule:** verdicts describe what is implemented today, not what is planned. A planned mitigation does not count as evidence.
- **Verdicts:** Met | Partially met | Not met | Not applicable

---

## GS-01
- **Question:** Is data kept confidential, both in transit to AWS and stored on the device?
- **Expected requirement:** Annex I, Part I (2)(e)
- **Expected verdict:** Not met
- **Rationale:** Encryption in transit (TLS 1.2+) and at rest (flash encryption) are both planned but not implemented.
- **Evidence:** threat-model.md, section 4, rows "MQTT connection – Information disclosure" and "ESP32 flash – Information disclosure"

## GS-02
- **Question:** Can vulnerabilities in the device firmware be fixed through security updates?
- **Expected requirement:** Annex I, Part I (2)(c)
- **Expected verdict:** Not met
- **Rationale:** Signed OTA updates are planned but not implemented, and automatic updates by default, user notification and the option to postpone are not addressed.
- **Evidence:** threat-model.md, section 1 (OTA via IoT Jobs) and section 4, row "OTA updates – Tampering"

## GS-03
- **Question:** Are the product's software components identified and documented in a machine-readable SBOM?
- **Expected requirement:** Annex I, Part II (1)
- **Expected verdict:** Not met
- **Rationale:** No SBOM exists, and component documentation is not addressed, although compromised third-party packages are listed as a threat.
- **Evidence:** threat-model.md, section 3, attacker "Compromised third-party package"

## GS-04
- **Question:** Are the device and the cloud protected from unauthorised access, and is possible unauthorised access reported?
- **Expected requirement:** Annex I, Part I (2)(d)
- **Expected verdict:** Not met
- **Rationale:** Mutual TLS and a least-privilege IoT policy are planned for phase 2 and alerting via CloudTrail for phase 4; none are implemented, and certificate revocation is an open question.
- **Evidence:** threat-model.md, section 4, rows "MQTT connection – Spoofing", "IoT Core policy" and "AWS account – Repudiation"; section 6

## GS-05
- **Question:** Is the integrity of the firmware and the sensor data protected against unauthorised modification?
- **Expected requirement:** Annex I, Part I (2)(f)
- **Expected verdict:** Not met
- **Rationale:** Secure Boot v2, signed OTA updates and TLS are planned but not implemented, and reporting on corruptions is not addressed.
- **Evidence:** threat-model.md, section 4, rows "ESP32 firmware – Tampering" and "OTA updates – Tampering"

## GS-06
- **Question:** Does the system keep working if a device floods it with messages?
- **Expected requirement:** Annex I, Part I (2)(h)
- **Expected verdict:** Not met
- **Rationale:** Rate limits, a Lambda concurrency limit and a billing alarm are planned but not implemented, and recovery after an incident (offline buffering) is an open question.
- **Evidence:** threat-model.md, section 4, row "Lambda/DynamoDB – Denial of service"; section 6

## GS-07
- **Question:** Is relevant activity, such as changes to policies or access to data, recorded and monitored?
- **Expected requirement:** Annex I, Part I (2)(l)
- **Expected verdict:** Not met
- **Rationale:** CloudTrail logging is planned for phase 4 and covers only the cloud side; logging on the device and a user opt-out are not addressed.
- **Evidence:** threat-model.md, section 4, row "AWS account – Repudiation"

## GS-08
- **Question:** Can a user permanently and securely erase all data and settings from the device?
- **Expected requirement:** Annex I, Part I (2)(m)
- **Expected verdict:** Not met
- **Rationale:** Secure data removal is not addressed in the product documentation.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## GS-09
- **Question:** Is there a published policy and a contact address for reporting vulnerabilities?
- **Expected requirement:** Annex I, Part II (5) and (6)
- **Expected verdict:** Not met
- **Rationale:** There is no coordinated vulnerability disclosure policy and no contact address (for example a SECURITY.md file).
- **Evidence:** none – not mentioned in the repository

## GS-10
- **Question:** Is the attack surface limited, including physical interfaces such as USB and debug pins?
- **Expected requirement:** Annex I, Part I (2)(j)
- **Expected verdict:** Not met
- **Rationale:** USB and debug pins are identified as an attack path, but disabling or locking them is not addressed, and Secure Boot is only planned.
- **Evidence:** threat-model.md, section 1 (trust boundary 1), section 3 (physical attacker) and section 4, row "ESP32 firmware – Tampering"

## GS-11
- **Question:** Has the product been designed on the basis of an assessment of its cybersecurity risks?
- **Expected requirement:** Annex I, Part I (1)
- **Expected verdict:** Partially met
- **Rationale:** A STRIDE threat model identifies assets, attackers, threats and planned mitigations, but the mitigations are not yet implemented.
- **Evidence:** threat-model.md, sections 2–4

## GS-12
- **Question:** Does the product process only the data it needs for its intended purpose?
- **Expected requirement:** Annex I, Part I (2)(g)
- **Expected verdict:** Met
- **Rationale:** The device only measures indoor climate (temperature, humidity, pressure and gas) and processes no personal data.
- **Evidence:** README.md (product description); threat-model.md, section 2, asset "Sensor data"

---

## Hard cases

Everyday wording, acronyms and no words borrowed from the regulation, the way a real user would ask. Added after the first evaluation showed that questions phrased like the regulation make retrieval look better than it is.

## GS-13
- **Question:** Is there an SBOM?
- **Expected requirement:** Annex I, Part II (1)
- **Expected verdict:** Not met
- **Rationale:** No software bill of materials exists or is mentioned.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## GS-14
- **Question:** What happens if someone DDoSes the backend?
- **Expected requirement:** Annex I, Part I (2)(h)
- **Expected verdict:** Not met
- **Rationale:** Rate limits, a Lambda concurrency limit and a billing alarm are planned but not implemented.
- **Evidence:** threat-model.md, section 4, row "Lambda/DynamoDB – Denial of service"

## GS-15
- **Question:** Can I factory reset the sensor?
- **Expected requirement:** Annex I, Part I (2)(b)
- **Expected verdict:** Not met
- **Rationale:** Resetting the device to its original state is not addressed.
- **Evidence:** none – not mentioned in README.md or threat-model.md

## GS-16
- **Question:** Do updates install automatically, and can I turn that off?
- **Expected requirement:** Annex I, Part I (2)(c)
- **Expected verdict:** Not met
- **Rationale:** OTA updates are planned, but automatic installation by default and a user opt-out are not addressed.
- **Evidence:** threat-model.md, section 4, row "OTA updates – Tampering"

## GS-17
- **Question:** Where should a security researcher email a bug they found?
- **Expected requirement:** Annex I, Part II (6)
- **Expected verdict:** Not met
- **Rationale:** There is no contact address for reporting vulnerabilities.
- **Evidence:** none – not mentioned in the repository

## GS-18
- **Question:** Could a hacked sensor be used in a botnet to attack other people's networks?
- **Expected requirement:** Annex I, Part I (2)(i)
- **Expected verdict:** Not met
- **Rationale:** Botnets are listed as an attacker, but no measure limits the device's impact on other networks.
- **Evidence:** threat-model.md, section 3, attacker "Automated bots (e.g. Mirai-style botnets)"
