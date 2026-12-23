// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! AGE encryption helpers backed by the Rust `age` crate.

use age::{Decryptor, Encryptor, Identity, Recipient, pq};
use anyhow::{Context, anyhow};
use std::io::{Read, Write};

/// Reads the public key of a reader, `age1pq1...`.
///
/// # Errors
///
/// Returns an error for anything else, including the keys made before 2027, `age1...`. The
/// files of a public site can be copied today, and a future quantum computer could open
/// those encrypted for such a key.
pub fn parse_reader(key: &str) -> anyhow::Result<pq::Recipient> {
    key.parse().map_err(|err| {
        // Only the form is checked, to give advice; the parser remains the judge.
        if key.starts_with("age1") && !key.starts_with("age1pq1") {
            anyhow!(
                "{key} is a key of the old format, which a future quantum computer could break: \
                 give this reader a new key, made by `rencrypt generate-keys`"
            )
        } else {
            anyhow!("invalid AGE public key {key:?}: {err}")
        }
    })
}

/// Reads a private key, `AGE-SECRET-KEY-PQ-1...`.
///
/// # Errors
///
/// Returns an error when the key is malformed or of the old format. It never contains the
/// key itself, because logs are kept.
pub fn parse_identity(key: &str) -> anyhow::Result<pq::Identity> {
    key.parse()
        .map_err(|err| anyhow!("invalid AGE private key: {err}"))
}

/// Encrypts bytes for all recipients and returns binary AGE ciphertext.
///
/// # Examples
///
/// ```
/// let recipient = age::pq::Identity::generate().to_public();
/// let encrypted = rencrypt::age_crypto::encrypt_bytes(b"hello", &[recipient]).unwrap();
/// assert!(encrypted.starts_with(b"age-encryption.org/v1"));
/// ```
pub fn encrypt_bytes(plaintext: &[u8], recipients: &[pq::Recipient]) -> anyhow::Result<Vec<u8>> {
    // AGE would accept an empty list and produce a file nobody can decrypt.
    if recipients.is_empty() {
        return Err(anyhow!("at least one AGE recipient is required"));
    }

    let encryptor = Encryptor::with_recipients(recipients.iter().map(|key| key as &dyn Recipient))
        .context("cannot create AGE encryptor")?;
    let mut encrypted = Vec::new();
    let mut writer = encryptor
        .wrap_output(&mut encrypted)
        .context("cannot write AGE header")?;
    writer
        .write_all(plaintext)
        .context("cannot write encrypted payload")?;
    // `finish` writes the last authenticated chunk. Without it, the file looks
    // valid but every reader rejects it as truncated.
    writer.finish().context("cannot finish AGE encryption")?;
    Ok(encrypted)
}

/// Decrypts binary AGE ciphertext with the first matching identity.
///
/// # Examples
///
/// ```
/// let identity = age::pq::Identity::generate();
/// let recipient = identity.to_public();
/// let encrypted = rencrypt::age_crypto::encrypt_bytes(b"hello", &[recipient]).unwrap();
/// let decrypted = rencrypt::age_crypto::decrypt_bytes(&encrypted, &[identity]).unwrap();
/// assert_eq!(decrypted, b"hello");
/// ```
pub fn decrypt_bytes(ciphertext: &[u8], identities: &[pq::Identity]) -> anyhow::Result<Vec<u8>> {
    // Reported here because the error of `age` would wrongly blame the file.
    if identities.is_empty() {
        return Err(anyhow!("at least one AGE identity is required"));
    }

    // This step only reads the header; a wrong key is detected just below.
    let decryptor =
        Decryptor::new_buffered(ciphertext).context("cannot parse AGE encrypted payload")?;
    let mut reader = decryptor
        .decrypt(identities.iter().map(|key| key as &dyn Identity))
        .context("cannot decrypt AGE payload with provided identities")?;
    let mut plaintext = Vec::new();
    // Reading to the end also verifies the authentication tag of each chunk, so
    // that a damaged or modified file is never returned as valid.
    reader
        .read_to_end(&mut plaintext)
        .context("cannot read decrypted AGE payload")?;
    Ok(plaintext)
}

/// Tells whether a decryption failed only because the file is for other readers.
///
/// Any other error means a damaged file, which must be reported.
pub fn is_wrong_key(error: &anyhow::Error) -> bool {
    matches!(
        error.downcast_ref::<age::DecryptError>(),
        Some(age::DecryptError::NoMatchingKeys)
    )
}

#[cfg(test)]
mod tests {
    use super::{decrypt_bytes, encrypt_bytes, is_wrong_key, parse_identity, parse_reader};
    use age::{Decryptor, pq, secrecy::ExposeSecret};
    use std::io::Read;

    /// Uses the `age` crate directly to decrypt, to prove that the output is
    /// standard AGE and not something only this module can read.
    #[test]
    fn encrypts_for_generated_identity() {
        let identity = pq::Identity::generate();
        let encrypted = encrypt_bytes(b"secret", &[identity.to_public()]).unwrap();

        let decryptor = Decryptor::new_buffered(encrypted.as_slice()).unwrap();
        let mut reader = decryptor
            .decrypt(std::iter::once(&identity as &dyn age::Identity))
            .unwrap();
        let mut decrypted = Vec::new();
        reader.read_to_end(&mut decrypted).unwrap();

        assert_eq!(decrypted, b"secret");
    }

    /// Both failures look alike, but only the first one is normal.
    #[test]
    fn tells_a_wrong_key_from_a_damaged_file() {
        let (owner, stranger) = (pq::Identity::generate(), pq::Identity::generate());
        let mut encrypted = encrypt_bytes(b"secret", &[owner.to_public()]).unwrap();
        let error = decrypt_bytes(&encrypted, &[stranger]);
        assert!(is_wrong_key(&error.unwrap_err()));
        // The last byte belongs to the authentication tag.
        *encrypted.last_mut().unwrap() ^= 1;
        let error = decrypt_bytes(&encrypted, &[owner]);
        assert!(!is_wrong_key(&error.unwrap_err()));
    }

    /// Keys are exchanged as text, which must survive the round trip.
    #[test]
    fn reads_keys_and_explains_the_refusal_of_old_ones() {
        let identity = pq::Identity::generate();
        let reader = parse_reader(&identity.to_public().to_string()).unwrap();
        let encrypted = encrypt_bytes(b"secret", &[reader]).unwrap();
        let read = parse_identity(identity.to_string().expose_secret()).unwrap();
        assert_eq!(decrypt_bytes(&encrypted, &[read]).unwrap(), b"secret");

        // Example of the AGE specification: a valid key, but of the old format.
        let old = "age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj";
        let error = parse_reader(old).unwrap_err().to_string();
        assert!(error.contains("old format"), "{error}");
        assert!(parse_reader("nothing").is_err());
    }
}
