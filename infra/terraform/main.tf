# One Ubuntu 24.04 (arm64) EC2 instance for the CRA gap analyzer, configured afterwards by
# the Ansible playbooks in ../ansible (hardening.yml, then deploy.yml). See ../README.md.

locals {
  name = "cra-gap-analyzer"
}

# Latest Ubuntu 24.04 LTS arm64 image published by Canonical.
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*"]
  }

  filter {
    name   = "architecture"
    values = ["arm64"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

data "aws_vpc" "default" {
  default = true
}

# ------------------------------------------------------------------ SSH key

resource "aws_key_pair" "deploy" {
  key_name   = local.name
  public_key = file(pathexpand(var.ssh_public_key_path))
}

# ------------------------------------------------------------------ Firewall

resource "aws_security_group" "server" {
  name        = local.name
  description = "CRA gap analyzer: SSH from the admin network, HTTP and HTTPS from anywhere"
  vpc_id      = data.aws_vpc.default.id

  tags = {
    Name = local.name
  }
}

resource "aws_vpc_security_group_ingress_rule" "ssh" {
  security_group_id = aws_security_group.server.id
  description       = "SSH from the admin network only"
  cidr_ipv4         = var.admin_cidr
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_ingress_rule" "web_ipv4" {
  for_each = toset(["80", "443"])

  security_group_id = aws_security_group.server.id
  description       = "Port ${each.value} from anywhere (IPv4)"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}

resource "aws_vpc_security_group_ingress_rule" "web_ipv6" {
  for_each = toset(["80", "443"])

  security_group_id = aws_security_group.server.id
  description       = "Port ${each.value} from anywhere (IPv6)"
  cidr_ipv6         = "::/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}

# Outbound: apt, Docker Hub, GitHub, Let's Encrypt, the embedding model download.
resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.server.id
  description       = "All outbound traffic"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# ------------------------------------------------------------------ Server

resource "aws_instance" "server" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  key_name               = aws_key_pair.deploy.key_name
  vpc_security_group_ids = [aws_security_group.server.id]

  # Same "deploy" user (sudo, SSH key) as the local VM.
  user_data = file("${path.module}/../cloud-init.yaml")

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required" # IMDSv2 only
    # 1 hop: processes on the host can reach the metadata service, Docker containers cannot.
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.root_volume_size
    encrypted             = true
    delete_on_termination = true
  }

  tags = {
    Name = local.name
  }

  lifecycle {
    # A newer Ubuntu image must not replace a running server; security updates come from
    # unattended-upgrades (hardening.yml). Recreate on purpose with: terraform apply -replace=aws_instance.server
    ignore_changes = [ami]
  }
}

# A fixed address, so the sslip.io hostname (and its certificate) survive a stop/start.
# AWS bills every public IPv4 address the same, so this costs nothing extra while attached.
resource "aws_eip" "server" {
  domain   = "vpc"
  instance = aws_instance.server.id

  tags = {
    Name = local.name
  }
}
