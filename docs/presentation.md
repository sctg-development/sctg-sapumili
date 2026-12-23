# Presenting a project

The viewer holds no text about any project. Titles, colours, logo and sections come from a
folder that you keep with your documents, so showing another project needs no change in the
code.

```text
my-project/
├── documents/          see Publishing
└── portal/
    ├── portal.yaml
    ├── home.en.md      text of the home page, one file per language
    ├── home.fr.md
    └── logo.svg        optional
```

Start from a copy of [`demo/portal`](../demo/portal/portal.yaml), which uses every option.

| Key | Meaning |
|---|---|
| `title` | Name of the site, required |
| `tagline` | Short sentence below the title |
| `logo` | Image file of the same folder. Without it, the logo of the viewer is used |
| `contact` | `name`, with an optional `url` (https) and `email`, at the bottom of each page |
| `colors` | `primary`, `background`, `surface`, `border`, written like `"#1a6e42"` |
| `access` | Who reads each folder, required: see [Publishing](publishing.md#2-choose-who-reads-what) |
| `ai` | Services of the [AI assistant](ai.md). Without it, the site has no assistant |
| `sections` | Order, `title` and `description` of the top-level folders |

A text is either the same for everyone, or given per language (`en`, `fr`, `zh`). A missing
language is replaced by English, then by any other.

Mistakes stop the publication with an explanation: unknown key, folder that does not exist,
missing logo, primary colour too light for a white text.

## Public and private parts

`portal.yaml` is read twice, because its two parts do not have the same readers.

| Part | Read by | Who can see it |
|---|---|---|
| `sections` | `rencrypt encrypt --portal` | Those who can read a document of the section |
| `access`, `ai.denied_groups` | `rencrypt encrypt --portal` | Nobody: they are never published |
| Everything else, including `ai.endpoints`, and `home.*.md` | The build of the site, with `PORTAL_DIR` | Everyone |

**Never write anything confidential in the home texts, the title or the tagline.**

## Commands

```sh
rencrypt encrypt --portal "$PWD/portal/portal.yaml" ...   # other options: see Publishing
cd "$VIEWER/web" && PORTAL_DIR=/path/to/my-project/portal npm run build
```
