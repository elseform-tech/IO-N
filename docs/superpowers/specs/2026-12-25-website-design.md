# A website for Ion

Status: approved on 25 December 2026. *(my call)* marks what was proposed rather than asked for.

## Why

People need a place to find out what Ion can do and to download it. It is for people who already use Claude Code or
Codex; one line covers everyone else.

## Goals

- In five seconds, a visitor knows that a sentence becomes a live app, and sees it happen.
- Download is one press or one pasted line away, at the top and at the bottom.
- Everything it says is true of the released version.

## Not goals

- No docs, blog, gallery, analytics, cookies, mailing list or contact section.
- Nothing about Ion accounts, not even that there are none.
- No change to Ion, other than the update ID below.

It has failed if it looks like any other AI product page, or reads like a manual.

## Approaches

| How the carousel shows apps | Trade-off |
|---|---|
| **The real apps, live, with made-up data (chosen, my call)** | Visitors can play with them, which proves the claim. Needs a small stand-in for `window.ion` |
| Recorded video | Shows all of Ion, but is heavy, dates quickly and cannot be touched |
| Screenshots | Quickest, but looks like every other product page and hides that the apps are alive |

## The page

About 200 words in all, without the install steps. Four parts:

**1. Hero**

> **/ion anything**
> Ask Claude Code or Codex for an app. It comes alive right beside your terminal.
> [Get Ion]   Free and open source, for macOS and Linux

"anything" becomes "a castle", "invaders", "my quota", once, and comes back. A screen
reader hears only "/ion anything".

Beside it stands Ion itself, large: "Hi, I'm Ion." It watches the pointer and answers when poked. As the page scrolls it
shrinks into the title bar, which stays at the top as Ion's own does.

Under it, "Watch me work." and the small Ion from Getting Started (`src/ui/welcome/tour.mjs`), playing itself.

**2. Carousel**

Headed "Say it. It's an app." The sentence stays on the left and types itself; its app is on the right. Scrolling down moves to the next. All five
exist already; the sentences are written for the site.

| Sentence, after `/ion` | App | Caption |
|---|---|---|
| what is my computer busy with | Computer load | Your machine, live. |
| how much Claude do I have left | Claude quota | Your limits, at a glance. |
| space invaders, but with sonar | Echo Invaders | For while your agent is busy. |
| a castle to defend through the night | Emberhold | For when it's *really* busy. |
| a story about a girl with a candle | The Candle Girl | Because you can. |
| Your turn. | a tile to type in | Go on. Type anything. |

**3. Why Ion**

Three lines, no cards:

> **Bring your own subscription**
> Use the Claude or ChatGPT plan you already have.
>
> **Every agent, one glance**
> See who's working, who's asking and who's done, across all your projects.
>
> **You hold the keys**
> Apps run in a sandbox. Each site and command waits for your yes.

**4. Download**

> **Get Ion**
> Paste this into your terminal: `curl …` [Copy]
> For macOS and Linux. Not on Windows yet.
> New to coding agents? Ion helps you set one up.

- The install line with a copy button, then a switch for macOS, Ubuntu and Debian, and other Linux. The visitor's system
  is chosen already.
- macOS leads with the install line, as the `.dmg` brings up Apple's warning. The way past that is written beside the `.dmg`.
- Every button says "Get Ion" and goes here, as a browser cannot tell which chip a Mac has.
- Copying the line makes Ion glad, with one burst of light.

Footer: GitHub, releases, privacy, MIT.

## Privacy page

A page of its own at `/privacy`, linked from the footer. Numbered clauses, in plain words:

> # Privacy Policy
> *Last updated: [date]*
>
> **In short:** Ion does not collect your data. Your work stays on your computer, except what you choose to send.
>
> **1. What this covers**
> This policy covers the Ion desktop app and this website. "We" means elseform-tech, the makers of Ion.
>
> **2. What we collect**
> Nothing. Ion has no analytics, tracking or crash reports.
>
> **3. What stays on your computer**
> Your projects, apps, notes and logs are stored on your computer. API keys you give Ion are stored encrypted, and are
> sent only to the site each key is for.
>
> **4. What Ion connects to**
> Ion checks GitHub for its own updates, and npm for new versions of Claude Code and Codex. These services see your IP
> address, as any site does.
>
> **5. Coding agents**
> Claude Code and Codex send your prompts, and the code they work with, to Anthropic or OpenAI. Their privacy policies apply.
>
> **6. Apps you make**
> Apps can reach only the sites you allow. Commands you approve run with your permissions and may connect to the internet
> themselves.
>
> **7. This website**
> This site uses no cookies or analytics. It is hosted on GitHub Pages, which logs visitors' IP addresses for security.
>
> **8. Deleting your data**
> Your data is on your computer, so you can delete it at any time by removing Ion's data folder and your project folders.
>
> **9. Changes**
> If this policy changes, we will update this page and the date above.

**To do first, in Ion:** `electron-updater` makes a random ID for each installation and sends it with every update check
(`x-user-staging-id`). Send the same fixed value for everyone, with a test, and release that before the site goes up.

If Ion ever has accounts, this page changes before they are released.

## Look

- Ion's own material: its dark colours, Commit Mono, `--glide` and `--settle`, and its face, whose eyes follow the pointer.
- Bold, not busy: one thing moves at a time, nothing moves for decoration, and scrolling is the browser's own.
- Each app in the carousel brings its own hue, and the page turns to it as you scroll.
- No cards, gradients, stock pictures or badges.

## How it is made *(my calls)*

- Plain HTML, CSS and JavaScript in `site/`, with no framework. A small script copies the font, face and tour from
  Ion's source, so there is one original of each.
- GitHub Pages, published by a workflow when `main` changes. The address is `elseform-tech.github.io/IO-N` until there is a domain.
- Copies of the apps live in `site/apps/`, each in a sandboxed frame as in Ion. The stand-in for `window.ion` plays
  made-up data. No real usage, names, folders or manifests are copied from anyone's computer.
- An app loads when it is nearly in view and rests when out of it. It takes keys, touch and scrolling only once pressed,
  so a game never traps someone scrolling past.
- Download links come from GitHub's latest release when the site is built, and the site is built again after each
  release. If that fails, they lead to the releases page.
- Nothing is loaded from other sites.

## It is ready when

- It works at 360px wide and on a large screen, by keyboard, and with reduced motion, where each app is simply shown.
- The headline and download button can be used without JavaScript.
- Every download link leads to a file, and each install step has been tried on its system or is listed as untried.
- `npm run lint`, `health`, `coverage` and `test:app` pass.

## Left to the builder

Exact spacing and sizes, the timing of the typing, the made-up data, and small changes to the wording within the
word limit.
