# Security

## What is protected

Documents, their names and the list of sections are encrypted with
[AGE](https://age-encryption.org) (X25519) before they leave the computer of the
publisher. The host, and anyone without a key, only sees file sizes, dates and opaque
names.

In the browser:

- the private key stays in memory. Signing out or reloading the page forgets it;
- only encrypted files are kept on the disk, and the reader can disable or erase them;
- fonts, workers and the editor come from the site itself. The browser tests fail when a
  page sends a request elsewhere.

## Known limits

- **A key cannot be taken back.** A reader who had access may have kept the documents.
  Publishing again with new keys only protects the new files.
- **Every key opens everything.** Groups of readers do not exist yet.
- **Existing files are not encrypted again** when the keys change. Delete the output
  folder first, as explained in [Publishing](publishing.md#3-encrypt).
- **File names are digests of the content.** Someone who already has a document can check
  whether it is on the site.
- **The site must be trusted.** Whoever can change the published files could add a script
  that steals the keys typed later. Protect the account of the host.
- **The Gerber viewer contains statistics code** from its authors. It is disabled, and
  the tests check that nothing is sent, but the code is still present. A content security
  policy is planned to block it entirely.
