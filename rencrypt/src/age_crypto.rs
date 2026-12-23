// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! AGE encryption helpers backed by the Rust `age` crate.

use age::{Decryptor, Encryptor, Recipient, x25519};
use anyhow::{Context, anyhow};
use std::io::{Read, Write};

/// Parses AGE X25519 public recipient keys.
pub fn parse_recipients(keys: &[String]) -> anyhow::Result<Vec<x25519::Recipient>> {
    if keys.is_empty() {
        return Err(anyhow!("no AGE public recipient keys were provided"));
    }

    // One malformed key stops everything: skipping it silently would publish
    // files that one of the intended readers cannot open.
    keys.iter()
        .map(|key| {
            key.parse::<x25519::Recipient>()
                .map_err(|err| anyhow!("invalid AGE public key {key:?}: {err}"))
        })
        .collect()
}

/// Encrypts bytes for all recipients and returns binary AGE ciphertext.
///
/// # Examples
///
/// ```
/// let identity = age::x25519::Identity::generate();
/// let recipient = identity.to_public();
/// let encrypted = rencrypt::age_crypto::encrypt_bytes(b"hello", &[recipient]).unwrap();
/// assert!(encrypted.starts_with(b"age-encryption.org/v1"));
/// ```
pub fn encrypt_bytes(
    plaintext: &[u8],
    recipients: &[x25519::Recipient],
) -> anyhow::Result<Vec<u8>> {
    // AGE would accept an empty list and produce a file nobody can decrypt.
    if recipients.is_empty() {
        return Err(anyhow!("at least one AGE recipient is required"));
    }

    // The `age` API works on trait objects, so that recipient types can be mixed.
    let recipient_refs: Vec<&dyn Recipient> = recipients
        .iter()
        .map(|recipient| recipient as &dyn Recipient)
        .collect();
    let encryptor = Encryptor::with_recipients(recipient_refs.into_iter())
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
/// let identity = age::x25519::Identity::generate();
/// let recipient = identity.to_public();
/// let encrypted = rencrypt::age_crypto::encrypt_bytes(b"hello", &[recipient]).unwrap();
/// let decrypted = rencrypt::age_crypto::decrypt_bytes(&encrypted, &[identity]).unwrap();
/// assert_eq!(decrypted, b"hello");
/// ```
pub fn decrypt_bytes(
    ciphertext: &[u8],
    identities: &[x25519::Identity],
) -> anyhow::Result<Vec<u8>> {
    // Reported here because the error of `age` would wrongly blame the file.
    if identities.is_empty() {
        return Err(anyhow!("at least one AGE identity is required"));
    }

    let identity_refs: Vec<&dyn age::Identity> = identities
        .iter()
        .map(|identity| identity as &dyn age::Identity)
        .collect();
    // This step only reads the header; a wrong key is detected just below.
    let decryptor =
        Decryptor::new_buffered(ciphertext).context("cannot parse AGE encrypted payload")?;
    let mut reader = decryptor
        .decrypt(identity_refs.into_iter())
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
    use super::{decrypt_bytes, encrypt_bytes, is_wrong_key, parse_recipients};
    use age::{Decryptor, secrecy::ExposeSecret, x25519};
    use std::io::Read;

    /// Uses the `age` crate directly to decrypt, to prove that the output is
    /// standard AGE and not something only this module can read.
    #[test]
    fn encrypts_for_generated_identity() {
        let identity = x25519::Identity::generate();
        let recipient = identity.to_public();
        let encrypted = encrypt_bytes(b"secret", &[recipient]).unwrap();

        let decryptor = Decryptor::new_buffered(encrypted.as_slice()).unwrap();
        let mut reader = decryptor
            .decrypt(std::iter::once(&identity as &dyn age::Identity))
            .unwrap();
        let mut decrypted = Vec::new();
        reader.read_to_end(&mut decrypted).unwrap();

        assert_eq!(decrypted, b"secret");
    }

    /// Round trip through the two public functions of this module.
    #[test]
    fn decrypts_with_generated_identity() {
        let identity = x25519::Identity::generate();
        let recipient = identity.to_public();
        let encrypted = encrypt_bytes(b"secret", &[recipient]).unwrap();

        let decrypted = decrypt_bytes(&encrypted, &[identity]).unwrap();

        assert_eq!(decrypted, b"secret");
    }

    /// Both failures look alike, but only the first one is normal.
    #[test]
    fn tells_a_wrong_key_from_a_damaged_file() {
        let (owner, stranger) = (x25519::Identity::generate(), x25519::Identity::generate());
        let mut encrypted = encrypt_bytes(b"secret", &[owner.to_public()]).unwrap();
        assert!(is_wrong_key(
            &decrypt_bytes(&encrypted, &[stranger]).unwrap_err()
        ));
        // The last byte belongs to the authentication tag.
        *encrypted.last_mut().unwrap() ^= 1;
        assert!(!is_wrong_key(
            &decrypt_bytes(&encrypted, &[owner]).unwrap_err()
        ));
    }

    #[test]
    fn parses_public_keys() {
        let identity = x25519::Identity::generate();
        let public = identity.to_public().to_string();

        let parsed = parse_recipients(&[public]).unwrap();

        assert_eq!(parsed.len(), 1);
        assert!(
            identity
                .to_string()
                .expose_secret()
                .starts_with("AGE-SECRET-KEY-")
        );
    }
}
