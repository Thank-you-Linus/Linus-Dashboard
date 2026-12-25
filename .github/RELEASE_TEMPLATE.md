# 🎉 Stable release story: reference and template

> The single template for the user-facing texts of a stable release: the story that opens the release
> note, the short Discord message, and the article (Reddit post). The release buttons (**Beta Release
> (manual)**, **Stable Release (manual)**) do not read this file: it is for the person or the agent who
> writes the texts. Procedure: [docs/RELEASE_GUIDE.md](../docs/RELEASE_GUIDE.md).

## Before you write

1. Reread the reference: `.github/release-highlights/2.0.0.md` (the story, exactly as published on the
   2.0.0 release) and `.github/release-highlights/2.0.0.discord.md` (its Discord message).
2. Follow the skeleton below and the names rule, whether you are an agent or a human.
3. Create `.github/release-highlights/<version>.md` and `.github/release-highlights/<version>.discord.md`
   in a PR merged **before** you click the **Stable Release (manual)** button: the button opens the
   note with the story and posts the Discord message on its own.

## Why 2.0.0 is the reference

- **A telling headline.** "your whole home, one gesture away" says what the user gains, not which
  version number changed.
- **One flagship feature, told first.** A single `## ✨` section says what was frustrating before,
  what changes now, then three or four concrete benefits, each one bold sentence plus an example.
- **Screenshots of the flagship feature.** The screenshots show it, one per situation (room,
  floor, whole home), each under a short `###` title. Write them `![alt text](images/release/<version>/<file>.png)`: the generator
  accepts only `](images/<path>)` (no title, no space, no `..`), the file must be committed, and
  it rewrites the link to the released commit. Any other form fails the "Generate release notes" step.
- **"Also in", one line per benefit.** Each line starts with an emoji and a bold benefit, then one
  sentence; an external contributor is thanked on their line (`thanks @name!`).
- **"Good to know when updating".** What the user will notice as different, and the update gesture,
  in a few lines.
- **English then French.** The whole English story, a `---` line, then the whole French story with the
  same sections.
- A short thank-you section (`## 🙏`) is allowed right after the title, as in the published 2.0.0,
  when there is a milestone to celebrate.

## Template

```markdown
# 🎉 Linus Dashboard <version> - <what the user gains, in a few words>

<!-- optional thank-you section, only for a milestone -->

## ✨ The big one: <the flagship feature>

<Before: what was frustrating. Now: what changes, in one or two sentences.>

- <emoji> **<Benefit>.** <A concrete example.>
- <emoji> **<Benefit>.** <A concrete example.>

### <emoji> <Situation>
![<What the screenshot shows>](images/release/<version>/<file>.png)

## 🚀 Also in <version>

- <emoji> **<Benefit>:** <one sentence> - thanks @<contributor>!

## 📝 Good to know when updating from <last stable>

- <What looks or behaves differently.>
- Update: **HACS → Linus Dashboard → Update**, then restart Home Assistant.

---

# 🇫🇷 Linus Dashboard <version> - <ce que l'utilisateur y gagne>

## ✨ La grande nouveauté : <la fonctionnalité phare>

<Avant : ce qui gênait. Maintenant : ce qui change.>

- <emoji> **<Bénéfice>.** <Un exemple concret.>

### <emoji> <Situation>
![<Ce que montre la capture>](images/release/<version>/<fichier>.png)

## 🚀 Aussi dans la <version>

- <emoji> **<Bénéfice> :** <une phrase> - merci @<contributeur> !

## 📝 Bon à savoir en venant de la <dernière stable>

- <Ce qui s'affiche ou se comporte autrement.>
- Mise à jour : **HACS → Linus Dashboard → Mettre à jour**, puis redémarrez Home Assistant.
```

## Names rule

A public text names only Linus Dashboard, Home Assistant, and a neighbouring integration or product only when the release changes something for its users (compatibility, migration). Never an internal project, a work tool, or the promotion of another product. This applies to the story, the Discord message and the article.

Exception in the reference: 2.0.0 names Linus Brain (lines 9, 36, 49 and 76 of `.github/release-highlights/2.0.0.md`), whose room light groups and presence moved to Linus Dashboard, and Magic Areas (lines 30 and 70 of the same file, lines 5 and 10 of `.github/release-highlights/2.0.0.discord.md`), back as a fallback. Those lines stay as published; do not copy these names into another release text.

## What to leave out

- **User-facing only.** Say what the user can now do or will notice, never how it was built.
- **No internal changes.** No CI, workflow, build, tests, tooling, release automation or internal
  refactoring, unless the user feels the result (faster, fixed), and then say the result.
- **Plain language.** Short sentences, no jargon, no commit message copied as is, no ticket number.
- **Bilingual.** Every text in English and French, the English first; the French says the same thing,
  it is not a word-for-word translation.

The full list of changes is generated under the story by the button
(`scripts/generate-release-notes.sh --ci --since-stable`, wording from
`.github/release-notes-i18n.tsv`): the story does not repeat it.

## Discord message

Same logic, much shorter: the file `.github/release-highlights/<version>.discord.md`, posted once in
Discord #annonces by the **Stable Release (manual)** button. Example: `.github/release-highlights/2.0.0.discord.md`.

- A first line with the version in both languages, then one 🇬🇧 block and one 🇫🇷 block.
- Each block: the flagship feature in one bold line, "Also" in one line (contributors thanked), the
  update gesture and the link to the notes.
- Placeholders: `{{VERSION}}` and `{{RELEASE_URL}}`, replaced when the message is sent.
- 1900 bytes at most once rendered (`npm run test:release` checks it): above, the message is cut.
- No screenshots, no "Good to know" list: the notes behind the link carry them.

The generic `.github/templates/discord-release.md` is only the fallback used when no `.discord.md`
exists for the version: do not use it as a model.

## From a note to an article (Reddit)

The article reuses the story for people who do not know Linus Dashboard yet. What changes:

- **A hook headline**: the user gain in one line, the same idea as the story's title, without the
  version number in front.
- **Two sentences on what Linus Dashboard is**: a Home Assistant dashboard that builds itself from
  your rooms and devices, with nothing to write.
- **The flagship feature only**, told as in the story, with one or two screenshots.
- No "Also in" list beyond one line, and no "Good to know" section: those speak to people already
  using it.
- Use one language per post: the English story for an English subreddit, the French one for a French
  community, never both in the same post.
- End with one install link, nothing else to click.

The "Switching to Linus Dashboard" pages are a different text: this section does not change them.
