output "public_ip" {
  description = "The server's public IPv4 address (Elastic IP)."
  value       = aws_eip.server.public_ip
}

output "hostname" {
  description = "DNS name that resolves to public_ip via sslip.io; used for the Let's Encrypt certificate."
  value       = "${replace(aws_eip.server.public_ip, ".", "-")}.sslip.io"
}

output "instance_id" {
  description = "EC2 instance id (e.g. for aws ec2 get-console-output, to check the SSH host key)."
  value       = aws_instance.server.id
}
