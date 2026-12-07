# SecureSense

A secure IoT sensor device, from firmware to cloud.

SecureSense is an ESP32-S3 device that measures indoor climate and sends data to AWS. It is built as a reference design for a secure connected product, using the EU Cyber Resilience Act as the benchmark.

## Architecture
- **Device:** ESP32-S3, ESP-IDF, FreeRTOS, custom I2C driver for the BME680 sensor
- **Cloud:** AWS IoT Core (MQTT over TLS, one X.509 certificate per device), Lambda, DynamoDB
- **Infrastructure:** Terraform
- **Security:** Secure Boot v2, flash encryption, signed OTA updates, threat model

## Repository layout
- `firmware/` – ESP-IDF project
- `infra/` – Terraform
- `docs/` – threat model, design decisions, CRA mapping

## Status
Nov 2026: development environment ready, threat model in progress.
Next milestone: sensor data to the cloud, with all infrastructure in Terraform.