# SecureSense

A secure IoT sensor device, from firmware to cloud.

SecureSense is an ESP32-S3 device that measures indoor climate and sends data to AWS. It is built as a reference design for a secure connected product, using the EU Cyber Resilience Act as the benchmark.

## Architecture
- **Device:** ESP32-S3, ESP-IDF, FreeRTOS, custom I2C driver for the BME680 sensor
- **Cloud:** AWS IoT Core (MQTT over TLS, one X.509 certificate per device), Lambda, DynamoDB
- **Infrastructure:** Terraform

## Security features (planned, see docs/threat-model.md)
None of these are implemented yet:
- Mutual TLS and least-privilege IoT policies (phase 2)
- Secure Boot v2 and flash encryption (phase 3)
- Signed OTA updates with anti-rollback (phase 3)

## Data collected
The device collects only temperature, humidity, air pressure and gas resistance from the BME680 sensor, plus a timestamp. It collects no personal data, no location and no user identifiers; the only identity is the device's own X.509 certificate.

## Repository layout
- `firmware/` – ESP-IDF project
- `infra/` – Terraform
- `docs/` – threat model, design decisions, CRA mapping

## Status
Dec 2026: development environment ready, threat model v0 published in `docs/threat-model.md`.
Next milestone: sensor data to the cloud, with all infrastructure in Terraform.
