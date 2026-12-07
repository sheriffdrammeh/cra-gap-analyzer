# SecureSense – Threat model v0

Status: draft v0 (Dec 2026). Method: STRIDE per component.

## 1. System overview
Data flow:
BME680 --I2C--> ESP32-S3 --MQTT/TLS (X.509)--> AWS IoT Core --Rule--> Lambda --> DynamoDB
                    ^                                   |
                    +------- OTA update (IoT Jobs) -----+

Trust boundaries:
1. Physical device – someone can take it home, open it and connect it to their computer.
2. Network (Wi-Fi and internet) – not controlled by me, so anyone on the same network or along the path can listen to or change the traffic.
3. AWS account – whoever gets access controls everything in the cloud: data, devices and costs.
4. Developer workstation and CI – where code and keys live; if breached, an attacker can steal keys and push malicious firmware or infrastructure code.

## 2. Assets – what must be protected?
| Asset | Why it matters |
|---|---|
| Device private key and certificate | The device's ID card. AWS only lets in devices with the right certificate that can prove they hold the private key. If stolen, anyone can impersonate my device |
| Firmware | The code running on the ESP32. If replaced, an attacker decides what the device does: send false data, leak the key or join a botnet |
| Sensor data | The value is in the data being correct. If someone changes 22 °C to 40 °C, the system makes wrong decisions (integrity) |
| OTA signing key | The most important key in the system. Devices only trust signed updates; if it leaks, malicious firmware can be pushed to every device at once |
| AWS credentials and IAM roles | Access to the whole cloud side: delete data, turn off devices, create expensive resources |
| Terraform state file (terraform.tfstate) | A map of all my AWS resources; can contain device private keys in plain text. If leaked, an attacker can impersonate every device and knows exactly how the cloud is set up |
| Availability of the service | The system must keep delivering data. If it stops, problems go unnoticed, decisions are made on old data and measurements are lost forever |

## 3. Attackers
| Attacker | Access | Goal |
|---|---|---|
| Someone with physical access to the device | Hardware, USB, debug pins | Read keys, swap firmware |
| Attacker on the same network | Wi-Fi, traffic | Read or change data |
| Attacker with a stolen device certificate | Internet | Send fake data |
| Myself or a teammate (by mistake) | Full access to code, keys and AWS | No goal – but a pushed secret or wrong setting gives others a way in |
| Compromised third-party package | Gets into my build through a dependency or CI action | Run hidden code in firmware or CI, steal secrets |
| Phishing attacker | Fake emails or login pages aimed at me | Steal my AWS or GitHub login and take over the cloud |
| Automated bots (e.g. Mirai-style botnets) | Scan the internet for weak or unpatched devices | Take over devices and use them in large attacks |

## 4. STRIDE per component
| Component | Threat (STRIDE) | Scenario | Mitigation (planned) | Phase |
|---|---|---|---|---|
| ESP32 firmware | Tampering | Attacker flashes modified firmware over USB | Secure Boot v2 | 3 |
| ESP32 flash | Information disclosure | Attacker dumps flash and extracts the private key | Flash encryption | 3 |
| MQTT connection | Spoofing | A fake device connects to IoT Core and sends false data | Mutual TLS with one X.509 certificate per device | 2 |
| MQTT connection | Information disclosure | Someone on the same Wi-Fi listens to the traffic | TLS 1.2+ encryption on all traffic | 2 |
| IoT Core policy | Elevation of privilege | Device A publishes to device B's topic | Least-privilege policy: each device can only use its own topic (${iot:Connection.Thing.ThingName}) | 2 |
| OTA updates | Tampering | Attacker sends a modified firmware update | Signed OTA updates verified on the device, plus anti-rollback | 3 |
| Lambda/DynamoDB | Denial of service | A buggy or hacked device floods the system with messages | Rate limits per device, Lambda concurrency limit, billing alarm | 2 |
| AWS account | Repudiation | Someone changes a policy and there is no record of who | CloudTrail logging of all changes, with alerts on sensitive actions | 4 |
| Developer workstation and CI | Information disclosure | I push a key or the Terraform state file to the public repo | .gitignore for secrets and *.tfstate, remote encrypted state in S3, secret scanning in CI | 2 |

## 5. Out of scope (v0)
- Side-channel attacks (power analysis, electromagnetic leakage): require lab equipment and expertise; revisit if the device handles more sensitive data.
- Physical destruction of the device: cannot be prevented in software; detected through the "device stopped sending" alarm.
- Attacks on AWS's own infrastructure: covered by AWS under the shared responsibility model.

## 6. Open questions
- How do I revoke a stolen device's certificate quickly, and how does the device get a new one? (phase 4)
- Where do I store the OTA signing key so it never touches AWS or CI? (phase 3)
- How long should the device buffer data offline before old measurements are dropped? (phase 2)
- Which CRA requirements does this threat model already cover, and which are missing? (phase 4 / CRA gap analysis)