# Infrastructure

- `cloud-init.yaml` – creates the `deploy` user (sudo, SSH key `~/.ssh/cra_vm`) on a fresh Ubuntu 24.04 server.
- `ansible/` – `hardening.yml` (firewall, SSH, fail2ban, updates), then `deploy.yml` (Docker, app, nginx, TLS, backups). Hosts: `cra-vm` (local VM) and `cra-aws` (group `aws`, a child of `cra`).
- `terraform/` – the AWS server for `cra-aws`.

## AWS (Terraform + Ansible)

One `t4g.small` (ARM) instance with Ubuntu 24.04 in `eu-north-1`. It has an encrypted root volume, requires IMDSv2 and has a fixed Elastic IP. SSH is open only to `admin_cidr`; ports 80 and 443 are open to everyone. The server gets a Let's Encrypt certificate for `<ip-with-dashes>.sslip.io`. `/api/assess` is turned off there (`enable_assess: false`), so the server never holds the Anthropic API key.

`hardening.yml` gives this server a 2 GB swap file (`swap_size_mb: 2048`, `vm.swappiness=10`), because a `t4g.small` (the free tier plan) has only 2 GB of RAM; the local VM gets no swap (`swap_size_mb: 0`).

You need AWS credentials in your shell (for example `AWS_PROFILE`), Terraform ≥ 1.6, and the key pair `~/.ssh/cra_vm{,.pub}`.

### Create

```sh
cd infra/terraform
# Put your public IP in terraform.tfvars (git-ignored), e.g. admin_cidr = "198.51.100.23/32"
curl -s https://checkip.amazonaws.com
terraform init
terraform plan -out=tfplan
terraform apply tfplan
terraform output -raw hostname     # e.g. 13-48-1-2.sslip.io
```

In `ansible/host_vars/cra-aws.yml`, set `public_hostname` to that hostname. Then connect once to accept the SSH host key. cloud-init may take a minute to create the `deploy` user. To be sure the key is the right one, compare its fingerprint with the one in `aws ec2 get-console-output --instance-id $(terraform output -raw instance_id) --latest`:

```sh
ssh -i ~/.ssh/cra_vm deploy@$(terraform output -raw hostname) true
```

### Deploy

```sh
cd infra/ansible
ansible-playbook hardening.yml --limit aws
ansible-playbook deploy.yml    --limit aws
```

The first `deploy.yml` run serves only port 80 at first. While it does, certbot gets the certificate through the HTTP-01 challenge (webroot), and then nginx switches to HTTPS. The play ends by calling `https://<hostname>/health` from your machine and checking the certificate. `certbot.timer` renews the certificate, and a deploy hook reloads nginx. To try this without using up Let's Encrypt's rate limits, run it with `-e letsencrypt_staging=true` first.

### Destroy

```sh
cd infra/terraform
ssh-keygen -R "$(terraform output -raw hostname)"   # forget the host key (before the outputs are gone)
terraform destroy
```

This deletes the instance, its disk (and with it the database and the backups in `/var/backups`), the Elastic IP, the security group and the key pair. To keep the data, copy a dump off the server first (`sudo cra-backup`, then `scp`). A new instance gets a new IP, so it also gets a new hostname: update `host_vars/cra-aws.yml` again.
