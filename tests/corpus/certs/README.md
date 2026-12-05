# Test certificates

Made with OpenSSL for the certificate tool's tests. Every key here is a throwaway
test key for `*.example.test` (a reserved name) and protects nothing.

| File | What it is |
| --- | --- |
| `root.pem`, `root.key` | Self-signed root CA, EC P-384 |
| `intermediate.pem`, `intermediate.key` | Issuing CA, RSA 2048; the key is PKCS#1 (`BEGIN RSA PRIVATE KEY`) |
| `leaf.pem`, `leaf.der`, `leaf.key`, `leaf.sec1.key` | Server certificate, EC P-256, with DNS and IP SANs, AIA, CRL and policy; the key as PKCS#8 and as SEC1 |
| `chain.pem` | Leaf, intermediate and root in order |
| `ed25519.pem`, `ed25519.key` | Self-signed Ed25519 certificate |
| `request.csr`, `other.key` | A certificate request with a full subject and SANs, RSA 2048 |
| `leaf-modern.pfx` | Leaf, chain and key as an OpenSSL 3 default PFX (AES-256, SHA-256 MAC); password `test` |
| `leaf-legacy.pfx` | The same with `-legacy` (RC2-40 certificates, 3DES key, SHA-1 MAC); password `test` |
| `intermediate-rsa.pfx` | The RSA issuing CA, its key and the root; password `test` |
| `leaf.encrypted.key` | The leaf key as encrypted PKCS#8 (AES-256-CBC, PBKDF2-SHA256); password `test` |
| `intermediate.encrypted-legacy.key` | The RSA key as old-style encrypted PEM (`Proc-Type: 4,ENCRYPTED`); password `test` |
| `chain.p7b` | Leaf, intermediate and root as a PKCS#7 bundle (PEM) |
| `leaf-nopass.pfx` | Leaf and key with an empty password (`-passout pass:`) |
