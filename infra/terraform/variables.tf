variable "region" {
  description = "AWS region."
  type        = string
  default     = "eu-north-1"
}

variable "admin_cidr" {
  description = "The only network allowed to reach SSH (port 22), e.g. your public IP as 203.0.113.7/32. Set it in terraform.tfvars (git-ignored)."
  type        = string

  validation {
    condition     = can(cidrhost(var.admin_cidr, 0)) && !endswith(var.admin_cidr, "/0")
    error_message = "admin_cidr must be a valid IPv4 CIDR such as 203.0.113.7/32, and not open to the whole internet."
  }
}

variable "instance_type" {
  description = "EC2 instance type (ARM / Graviton: the AMI below is arm64)."
  type        = string
  default     = "t4g.small"
}

variable "root_volume_size" {
  description = "Root volume size in GiB. Docker images, the image build and the embedding model need more than the 8 GiB default."
  type        = number
  default     = 20
}

variable "ssh_public_key_path" {
  description = "Public key registered as the EC2 key pair. Must match the key in infra/cloud-init.yaml."
  type        = string
  default     = "~/.ssh/cra_vm.pub"
}
