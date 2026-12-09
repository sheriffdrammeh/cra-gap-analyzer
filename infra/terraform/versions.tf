terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # Exact pin; .terraform.lock.hcl (committed) pins the checksums too.
      version = "= 6.75.0"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project = "cra-gap-analyzer"
    }
  }
}
