// Names for the object identifiers that show up in everyday certificates.

export const NAME_ATTRS: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.15': 'businessCategory',
  '2.5.4.17': 'postalCode',
  '2.5.4.42': 'GN',
  '2.5.4.97': 'organizationIdentifier',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '0.9.2342.19200300.100.1.1': 'UID',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
  '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
}

export const SIGNATURE_ALGS: Record<string, { name: string; hash?: string }> = {
  '1.2.840.113549.1.1.4': { name: 'MD5 with RSA', hash: 'MD5' },
  '1.2.840.113549.1.1.5': { name: 'SHA-1 with RSA', hash: 'SHA-1' },
  '1.2.840.113549.1.1.11': { name: 'SHA-256 with RSA', hash: 'SHA-256' },
  '1.2.840.113549.1.1.12': { name: 'SHA-384 with RSA', hash: 'SHA-384' },
  '1.2.840.113549.1.1.13': { name: 'SHA-512 with RSA', hash: 'SHA-512' },
  '1.2.840.113549.1.1.10': { name: 'RSA-PSS' },
  '1.2.840.10045.4.1': { name: 'ECDSA with SHA-1', hash: 'SHA-1' },
  '1.2.840.10045.4.3.2': { name: 'ECDSA with SHA-256', hash: 'SHA-256' },
  '1.2.840.10045.4.3.3': { name: 'ECDSA with SHA-384', hash: 'SHA-384' },
  '1.2.840.10045.4.3.4': { name: 'ECDSA with SHA-512', hash: 'SHA-512' },
  '1.3.101.112': { name: 'Ed25519' },
  '1.3.101.113': { name: 'Ed448' },
}

export const KEY_ALGS: Record<string, string> = {
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.113549.1.1.10': 'RSA-PSS',
  '1.2.840.10045.2.1': 'EC',
  '1.2.840.10040.4.1': 'DSA',
  '1.3.101.110': 'X25519',
  '1.3.101.111': 'X448',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
}

/** Named curves, with the name WebCrypto uses where it supports them. */
export const CURVES: Record<string, { name: string; webCrypto?: 'P-256' | 'P-384' | 'P-521'; bytes?: number }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256', webCrypto: 'P-256', bytes: 32 },
  '1.3.132.0.34': { name: 'P-384', webCrypto: 'P-384', bytes: 48 },
  '1.3.132.0.35': { name: 'P-521', webCrypto: 'P-521', bytes: 66 },
  '1.3.132.0.10': { name: 'secp256k1' },
  '1.3.36.3.3.2.8.1.1.7': { name: 'brainpoolP256r1' },
  '1.3.36.3.3.2.8.1.1.11': { name: 'brainpoolP384r1' },
}

export const EXTENSIONS: Record<string, string> = {
  '2.5.29.14': 'Subject key identifier',
  '2.5.29.15': 'Key usage',
  '2.5.29.17': 'Subject alternative names',
  '2.5.29.18': 'Issuer alternative names',
  '2.5.29.19': 'Basic constraints',
  '2.5.29.30': 'Name constraints',
  '2.5.29.31': 'CRL distribution points',
  '2.5.29.32': 'Certificate policies',
  '2.5.29.35': 'Authority key identifier',
  '2.5.29.37': 'Extended key usage',
  '1.3.6.1.5.5.7.1.1': 'Authority information access',
  '1.3.6.1.5.5.7.1.24': 'TLS feature',
  '1.3.6.1.4.1.11129.2.4.2': 'Certificate Transparency timestamps (SCTs)',
  '1.3.6.1.4.1.11129.2.4.3': 'Certificate Transparency precertificate poison',
  '1.3.6.1.4.1.311.21.7': 'Microsoft certificate template',
  '1.3.6.1.4.1.311.20.2': 'Microsoft certificate template name',
  '1.3.6.1.4.1.311.21.10': 'Microsoft application policies',
}

export const KEY_USAGE = [
  'Digital signature',
  'Non-repudiation',
  'Key encipherment',
  'Data encipherment',
  'Key agreement',
  'Certificate signing',
  'CRL signing',
  'Encipher only',
  'Decipher only',
]

export const EXT_KEY_USAGE: Record<string, string> = {
  '1.3.6.1.5.5.7.3.1': 'TLS server',
  '1.3.6.1.5.5.7.3.2': 'TLS client',
  '1.3.6.1.5.5.7.3.3': 'Code signing',
  '1.3.6.1.5.5.7.3.4': 'Email protection (S/MIME)',
  '1.3.6.1.5.5.7.3.8': 'Time stamping',
  '1.3.6.1.5.5.7.3.9': 'OCSP signing',
  '1.3.6.1.5.5.7.3.17': 'IPsec IKE',
  '1.3.6.1.4.1.311.20.2.2': 'Smart card logon',
  '1.3.6.1.4.1.311.10.3.12': 'Document signing',
  '1.3.6.1.5.2.3.5': 'Kerberos KDC',
  '2.5.29.37.0': 'Any purpose',
}

export const POLICIES: Record<string, string> = {
  '2.23.140.1.1': 'Extended Validation (EV)',
  '2.23.140.1.2.1': 'Domain validated (DV)',
  '2.23.140.1.2.2': 'Organization validated (OV)',
  '2.23.140.1.2.3': 'Individual validated (IV)',
  '2.5.29.32.0': 'Any policy',
}

export const AIA_METHODS: Record<string, 'OCSP' | 'CA issuers'> = {
  '1.3.6.1.5.5.7.48.1': 'OCSP',
  '1.3.6.1.5.5.7.48.2': 'CA issuers',
}
