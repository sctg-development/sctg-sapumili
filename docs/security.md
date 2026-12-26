# Security

## What is protected

Every document of a group, with its name, folder and section title, is encrypted with
[AGE](https://age-encryption.org) before it leaves the computer of the publisher. Only the
readers of this group can open it.

The keys combine X25519 with ML-KEM-768, a method that resists quantum computers. This matters
for a public site: anyone can copy the encrypted files today and try to open them in twenty
years. Keys of the previous format are refused.

| Without a key, or with the key of another group | |
|---|---|
| Public documents, and the public texts of `portal.yaml` | visible |
| Contents, names, folders, titles, symbols, search indexes and vectors of private documents | hidden |
| Names of the groups | hidden |
| Number of readers, number of different sets of rights, sizes, dates | **visible** |

Documents are encrypted for the key of their group. Readers receive the keys of their groups in a
*keyring*, encrypted for the key of each of them.

Names of encrypted files are computed from the content, the keys of the group and a secret
kept in `keys/names.secret`. Someone who already has a document cannot check whether it is
on the site, nor whether two groups share it.

Mistakes stop the publication instead of being guessed: a document without a rule, a rule
that matches nothing, a group without a key.

In the browser:

- the private key and those of the groups stay in memory. Signing out or reloading the page forgets it;
- only encrypted files are kept on the disk, and the reader can disable or erase them;
- pages cannot contain HTML, and SVG pictures are shown in a way that never runs their
  scripts;
- the search runs in the browser, for words and for meaning: the query is never sent;
- fonts, workers and the editor come from the site itself;
- a content security policy, in `web/csp.ts`, refuses scripts written in a page or coming
  from another server, and any message to another server, except the AI services listed in
  `portal.yaml`. The browser tests attack the
  site to check it, and fail when an ordinary page breaks one of these rules.

## Known limits

- **A key cannot be taken back.** A reader who had access may have kept the documents.
  Publishing again without this key protects the site from then on, not these copies.
- **A public document cannot be taken back either.** It is removed from the site at the next
  publication, but copies may exist, and browsers may keep it for a day.
- **Old publications must not stay online.** Some hosts keep every previous version at its
  own address: delete those that a former reader could open.
- **A key belongs to one person.** Two people who share a key cannot be separated.
- **The policy does not cover everything.** It allows styles written in the page, which the
  editor and the CAD viewer need. On hosts without custom headers, such as GitHub Pages,
  other sites can also show this one inside their pages.
- **The site must be trusted.** Whoever can change the published files could add a script
  that steals the keys typed later. Protect the account of the host.
- **The address must not be shared.** All the sites under the same host name, such as
  `name.github.io`, can read each other's browser storage. Give a confidential site its
  own domain name.
- **The AI assistant sends documents outside.** Read [its page](ai.md#what-to-know-first)
  before you allow it. A reader can turn off the question asked before each private document;
  `denied_groups` is the only limit that they cannot remove. Without `ai` in `portal.yaml`, no other server can be contacted.
- **The demonstration is not protected.** Its private keys, `demo/test-key-*.txt`, and
  its name secret are public on purpose. Never encrypt a real document for them.
- **The Gerber viewer contains statistics code** from its authors. It is disabled, and
  the security policy would refuse its messages, but the code is still present.
