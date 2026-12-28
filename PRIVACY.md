# pact — Privacy Policy

<!--
OWNER CHECKLIST — delete this comment once every item is done. Search this file for "TODO" to find them all. `bun run release:check`
lists every placeholder still left in the repo, with line numbers, and fails a store build until they are gone.
  1. Effective date and "last updated" date.
  2. Who is responsible for pact (name or company) and a real contact address (privacy@pact.example is a placeholder).
  3. Where the Supabase project is hosted (region), and what safeguards cover data that leaves your country (§8a).
  4. Which service sends the email sign-in codes (only matters if WXT_EMAIL_SIGN_IN=true in the published build).
  5. How long database backups are kept (§7) — it depends on the Supabase plan the project is on when you publish.
  6. Which VibeParty transport the published build uses (Supabase Realtime, or a separate relay set at build time).
  7. Re-read §3 and §6 against the final build — the policy describes the code as it was when it was written. In particular check that
     the in-app "Delete my account" button, the Report buttons, the feature-flag read and the Terms notice behave as §3, §3b and §8 say.
  8. Chrome Web Store → Privacy practices: declare the data in docs/STORE_LISTING.md (including the anonymous usage counts, §3a).
  9. Have a lawyer read §8a (legal bases, rights, transfers) for the countries you launch in.
This file is the single source of truth: the in-extension page (privacy.html) renders it, so edit it here and nowhere else.
-->

**Effective date:** **TODO(owner): effective date, e.g. 2026-12-01** · **Last updated:** **TODO(owner): date**

**Who we are:** **TODO(owner): your name or company** ("we", "us") makes pact, a browser extension that replaces your new-tab page.
**Contact:** **TODO(owner): replace with a real address — privacy@pact.example is a placeholder**
**Related:** the [Terms of service](TERMS.md) and the [Community guidelines](COMMUNITY_GUIDELINES.md).

## The short version

- **Without an account, what pact keeps for you stays on your device.** As a guest you get search, your shortcuts, the built-in tools and the camera; notes, tasks, the focus timer and settings need an account. From a browser with no account pact sends two things only: anonymous usage counts — which features are used, never what you write, search or open (§3a), which you can switch off — and a plain request, at start-up and at most every 10 minutes while a pact page is visible, for a small public list of feature switches that tells it which features are currently on (§3c). Neither contains anything you wrote.
- **If you sign in**, your profile and your notes are stored in your account so they follow you between devices. If you join a Community, your messages and files are stored there for the other members. If you use *Activity* (24-hour notes, hearts, comments and replies), what you post there is stored for the people you chose, as described in §3.
- **No ads, no third-party analytics or trackers, and we never sell your data.** pact counts its own usage, anonymously and in the open (§3a): what is counted, where it goes, how long it is kept, and the switch that turns it off.
- **Reports are private.** If you report a message, a person, a note, a comment or a community, only we read it, in a private dashboard, and the person you reported is never told it was you (§3b).
- **You're in control.** You can export your data, erase what's on your device, leave communities, and **delete your account from inside pact** — which removes what we hold about you (§8).

## 1. What pact is

pact is a new-tab extension for Chrome, Edge and other Chromium browsers (and Firefox). It gives you a search box and shortcuts, notes, a task board, a focus timer, small offline tools, chat communities, a "watch YouTube together" mode, an optional "Now playing" feature that shows the song playing in a music tab, and "Activity": short notes that last 24 hours, hearts, comments and replies between people who can see each other. Everything the extension can do is listed in the permission table in §6. **pact has no paid features or ads today.** If that changes, this policy changes first (§11).

## 2. What stays on your device

Most of pact runs entirely inside your browser. This is stored in your browser's own storage (local storage, IndexedDB and the extension's `storage.local`), on your computer only:

| What | Details |
| --- | --- |
| Home | Your pinned shortcuts, the sites you hid, your recent searches (the last few), your layout, clock and widget choices, the custom Home you arranged and what its widgets hold (habits, moods, lists, sticky notes, the places, coins or shares you follow; pictures you add to a photo widget are kept in IndexedDB, are never uploaded and are not part of a backup file), how big the clock and the search box are, your main focus for each day, and the text in the Quick note box |
| API keys for widgets | Only if you attach one. A key is kept in this browser, is sent only to the service it belongs to (§3d), and is never part of a backup, a snapshot or anything sent to us. It is removed when you remove it, when a different account signs in, or when you erase your data |
| Appearance and settings | Theme, style (and its colour tone), accent colour, fonts, corner roundness, search bar effect, wallpaper (a wallpaper picture or video is kept in IndexedDB on this device and never uploaded; a video is also never part of a backup file), animation and sound preferences |
| Tasks and timer | Your Kanban boards and tasks, focus timer settings and session history |
| Chat demo | **Direct messages with the demo friends are a local simulation.** The "friends" are made up and run on your device; nothing you type there is sent to anyone (a GIF you pick there is the one exception to "nothing is sent": the picker asks KLIPY through our server, see §3). Real conversations happen in Communities and in private replies about someone's note or song. (Likes, comments and replies from *Activity* are different: they are real, are sent to the other person's account, and are described in §3.) |
| Quick capture | The toolbar popup and the **C** shortcut write to the same storage. An unsent draft is kept so a closed popup doesn't lose your words. |
| Tour and tips | Whether you have seen the first-run tour |
| Now playing | Whether you turned it on, a copy of who you chose to share with, and whether sharing is paused. What is playing in your music tab is kept in the browser's session memory only to show it to you on Home, and is gone when the browser closes |
| Activity | Only if you open it: which notes the Activity sheet on Home has already shown you — the time of the newest note you were shown, and how many hearts and comments your own note had then — so it can say what is new. Nothing about the people or the text is kept. It is removed if a different account signs in or you erase your data |

Uninstalling the extension removes all of this from your browser. You can also erase it yourself at any time (see §8).

When you use the search box, your search text is handed to **your browser's default search engine**, which handles it under its own privacy policy. pact keeps only your recent searches, on your device.

**Firefox.** Firefox asks you to allow each kind of data before pact sends it: your account details at sign-in, a watch-together party, Now playing, the place for a weather widget, an API key or a username you give a widget, and the anonymous usage counts. If you decline, that feature stays off and pact keeps working without it.

**Camera.** If you open pact's Camera, your browser asks permission to use your camera (and, only when you record a video with sound switched on, your microphone). The video stays on your device: it is shown in the page, and photos or videos you take are saved in this browser's local storage (IndexedDB; the latest 24, up to 1 GB). pact never uploads, shares or analyses them. The camera and microphone turn off when you close the Camera, switch away from the tab for a while, or close pact. You can delete captures at any time in the Camera, and they are removed if a different account signs in on this device or you use Erase everything. You can withdraw permission in your browser's site settings.

**Your own commands.** Quicklinks, snippets and aliases you create for the search box are stored on your device only (and are part of a backup you export). Nothing about them is sent anywhere; a quicklink only contacts its website when you press Enter on it.

## 3. If you sign in

You can sign in with **GitHub** or **Google**. If email sign-in is switched on in your copy of pact, you can also use a **one-time code sent to your email**. There are no passwords: you sign in on GitHub's or Google's own page and pact never sees your password there.

We run pact's backend on **Supabase** (hosting, database, authentication, file storage, realtime messaging and small server functions). **TODO(owner): hosting region.** pact is not end-to-end encrypted: the people who administer the Supabase project can technically reach stored data. **We do not read your notes, messages or replies as a matter of course.** We look at stored content only to run, secure and debug the service, to look into abuse (for example a message or note someone reported, §3b, or a security incident), or when the law requires it.

**Your account.** Supabase keeps what the sign-in provider shares: your email address, a provider ID, and usually your name and avatar link. pact uses your provider name only to suggest a display name.

**Your profile.** Display name, @username, role, bio, and optionally a profile picture. These are visible to the people you share a Community with. The email address your sign-in provided is stored privately (it can't be edited): only you can read it.

**Profile picture (optional).** It's cropped to a small square on your device and stored in a public image bucket under a random file name. Anyone who has the link can open it; pact only shows the link to people who can see your profile and to the people in a VibeParty room you join.

**Notes.** Notebooks and notes (titles, text, pins, timestamps) sync to your account so they work offline and appear on your other devices. Only you can read them: access is restricted to your account by row-level security in the database. When you delete a note it is kept in your account marked as deleted, so your other devices learn about the deletion; it isn't shown to anyone and is removed for good when your account is deleted. Signing out removes your notes from this device (they stay in your account).

**Communities.** A Community is a private, invite-only group. If you create or join one, the following is stored for its members:

- the community, its channels and its invites (codes can expire, have a use limit and be revoked);
- your membership and role, and any ban or timeout applied to you;
- your messages, replies and reactions, including images, short videos (up to 25 MB) and links;
- what you have read in each channel (used for unread counts, and visible only to you).

Members can see your display name, @username, role, bio, profile picture and the social links (up to five) you choose to add, and **never your email**. Your email is simply the one your sign-in provided; it can't be edited, and your @username is chosen once during the welcome form and then can't be changed. Attachments live in a private bucket and are opened through short-lived links. Moderators can hide a message; the original is kept so moderators can review or restore it. "Typing…" indicators are sent live to members and are not stored. The admin can delete a community, which deletes its channels, messages and uploaded files. If you leave a community, or are removed from it, your earlier messages stay there for the other members until you delete them or delete your account (§8), and the files you attached stay until the community is deleted or the message is.

**GIFs.** The GIF picker sends your search words (or "trending") and a sign-in token to our server function, which asks **KLIPY** for results with pact's key, so KLIPY sees our server, not you. We ask KLIPY only for results rated PG-13 or milder, and we drop any advertising KLIPY includes, so pact shows no ads. A GIF you post in a Community is shared as a link to KLIPY's own copy: when the browser of each member who sees it displays it, that browser loads the image from KLIPY's servers, and KLIPY sees that request (such as an IP address) under its own policy. In Direct messages with the demo friends (a local simulation, §2) the GIF stays on your device, but your own browser still loads the image from KLIPY.

**Discover (news and articles).** When you open Discover while signed in, pact sends the web addresses of the feeds you follow, or have added yourself, to your project's `feeds` Edge Function together with your sign-in token (and, when you press refresh, a request to read them again; when you open a story that came without its text, which story). The function downloads those feeds on pact's behalf (so the publishers see the server's address, not yours), keeps the result in memory for up to 10 minutes, and returns the article titles, summaries, pictures' addresses and, when the publisher includes it, the article text. It does not store what you read or follow. Article pictures are loaded directly from the publishers' servers when you view a story (without a Referer header), so a publisher can see your IP address and that a picture was requested. Opening an article's original page or a link inside it contacts that site in the usual way. The sources you follow, hidden sources, custom feed addresses, the language you chose to read in, the stories you saved (title, summary, link and picture address — not the article text), which stories you have read, and a short-lived cache of the latest headlines are stored on your device only; all of it is removed when a different account signs in or you erase your data.

**Now playing (optional, off by default).** If you turn on *Detect music in this browser* (Settings → Profile, or the Now playing widget on Home), your browser asks whether pact may read tabs on the music players it supports: `open.spotify.com` (Spotify), `music.youtube.com` (YouTube Music), `soundcloud.com`, `music.apple.com` (Apple Music), `www.deezer.com` and `tidal.com`. pact only gets that access when you say yes, and only registers its script on those six sites then. From those tabs it reads what the player itself says it is playing — the track title, artist, album, the address of the cover image and, where the page offers one, a link to the track — and whether it is playing or paused. It reads nothing else on those pages, nothing on any other site, and never sends the address or title of any tab. There is no Spotify (or other) account connection: pact never sees your music account.

- **Without an account**, or with *Share with → Nobody* (the default), that information stays in your browser and is shown only to you, on Home. **Nothing is sent to us and nothing is stored in your account.**
- **If you sign in and choose *My communities* or *Everyone*,** pact sends the track to your account when it changes (after a few seconds, so skipping through songs shares nothing) and about every 30 seconds while it plays. It stores one row per person: title, artist, album, cover address, track link, the service, and the time of the last update — no history, and nothing about what you played before. The row is removed when you pause or stop the music, close the tab, pause sharing, choose Nobody, turn detection off or sign out; setting *Nobody* also deletes it in the database itself. If your browser closes or crashes, the row stops being visible after 2 minutes and is swept away soon after; it is deleted with your account.
- **Who sees it:** with *My communities*, people who share a community with you; with *Everyone*, anyone signed in to pact. They see it as a small badge on your avatar and as a "Listening now" row on your profile card (title, artist, cover, the service and, where there is one, a link to the track), and only while it is fresh. Nobody else can read it, and the database refuses anything that is not plain text and an address on the music service's own hosts.
- **Covers:** another person's browser loads a cover image from the music service's own image servers (for example Spotify's `scdn.co`), which see that request under their own policy. pact never loads an image from any other address.
- **Turn it off** at any time with the same switch: pact removes its script, gives the browser permission back and deletes the row.

**Link previews.** When a message contains a link, our server function fetches that page (not your browser) to get a title, description and image, caches the result (the page's address, title, description and a copy of its thumbnail) for about a week, and keeps the thumbnail in a public image bucket. These cache entries are not linked to any account: they are shared between everyone who posts the same link, are refreshed after about a week, and so are not removed when an account is deleted. Don't paste a link that is private (for example one with a secret in its address) into a message. The linked site sees our server, not you.

**VibeParty (watch together).** A party needs a signed-in account, because your account is who the other people see: there is no separate name to type and no guest mode. On youtube.com, pact reads the state of the video you're watching (playing, paused, position, title) so it can sync with the room. The room runs on a private Supabase Realtime channel named after the room code. **What the other people in the room see of you** is your display name, @username and profile picture — the same public profile other people can already see in Communities, never your email — plus your playback state, chat messages, reactions and queue additions. Your picture is shared as the name of its file in our public image bucket, and each member's own pact builds the address from that name, only ever for that bucket, so another member cannot make your browser load an address of their choosing. To show who you are on the YouTube page and in the toolbar popup, pact keeps a copy of your display name, @username and picture file name in the extension's storage on your device, and removes it when you sign out. When you open the toolbar popup on a YouTube video, pact reads the title and address of that tab (through the same youtube.com access) and loads the video's thumbnail from YouTube's image server, so it can offer "Watch together" for that video; it reads nothing about your other tabs. **Nothing is written to a database**; one member's browser acts as host and holds the room's recent chat and queue in memory until the party ends. Anyone with the room code can join, so treat it like a password. **TODO(owner): confirm this is the transport the published build uses; if a separate relay server is configured at build time, state who runs it.** If you open a YouTube link that carries a pact invite, pact offers to join the party (it never joins by itself) and removes the invite from the address bar once it has read it. To show a video's title in the queue, pact also fetches that video's public watch page from youtube.com (without cookies) and reads its title, and it loads the video's thumbnail from YouTube's image server. pact only reads the YouTube page your tab is already on, plus the public page and thumbnails of videos in the queue; VibeParty adds no scripts to any other site (the music-tab script of *Now playing* is separate, and only exists if you turn that on — see above).

**Activity (24-hour notes, hearts, comments and replies).** Optional, and only with an account. It is separate from your private notebooks (those are never shown to anyone).

- **Your note.** A note is up to 60 characters of text and/or one song that you choose to attach (its title, artist, album, cover address, the service and a link — pact never attaches a song on its own). You have one note at a time; posting again replaces it. **It is visible for 24 hours, then it is gone from view and deleted from our database.** The moment it expires nobody can read it, not even you; the row itself is removed when the next 24-hour note is posted by anyone, or sooner if you delete it, replace it or delete your account. Its comments and hearts are deleted with it.
- **Who sees it** is your choice, in Settings: *My communities* (the default: people who share a community with you), *Everyone* (anyone signed in to pact) or *Nobody*. Choosing *Nobody* deletes your note, and its comments and hearts, in the database and stops you posting new ones. Strangers see nothing unless you chose *Everyone*.
- **Hearts.** You can heart someone's note, or the song someone is listening to right now (if they let you see it, as in *Now playing* above). A heart is stored as who, what and when, until you take it back, or until the note it was on is replaced, expires or is deleted. Only the person who gave a heart and the owner of what was hearted can see who it was; everyone else only sees a number. Hearting also sends that person an *activity message* ("someone liked this") with a copy of the note's text and song, or of the song you hearted, so it still makes sense after the note has expired. **That copy is the only place a song someone was listening to can be kept**: a heart on a song stores its title, artist and cover address in the heart (until it is taken back) and in the message (until its recipient deletes it). *Now playing* itself still keeps no history.
- **Comments** are public text (up to 200 characters) under a note, visible to everyone who can see the note, including people you have never met if you chose *Everyone*. The person who wrote a comment, and the owner of the note, can delete it; comments are deleted with their note. The note's owner also receives an activity message with the comment.
- **Replies and the activity inbox.** Likes, comments and private replies (up to 500 characters) arrive as *activity messages*, shown in the bell and under Direct messages. They are real and stored in your account's database: the person who wrote one and the person who received it can read it, and nobody else apart from the people who administer the project (see the start of this section). **They are kept until the person who received them deletes them, or until either account is deleted.** You can reply only to someone whose current note or song you can see, or who wrote to you first. If someone takes back a heart, the message they already sent stays until you delete it; if you delete it and they heart again later, you are told again.
- **Mute and block.** From someone's card you can mute or block them. Your list is stored in your account — the account ID of each person, whether you muted or blocked them, the name you knew them by, and when — and **only you can read it**: they are never told, and cannot see that they are on it. *Mute* hides their notes, songs and activity from you; what they send you is kept, out of your sight, until you unmute them. *Block* does the same in both directions: they stop seeing your notes and songs, their hearts, comments and replies to you are refused, and the comments and hearts the two of you left on each other's notes are deleted. Both end when you take the person off your list, and the list entry is deleted with either account. Mute and block do not apply to Communities or to the simulated Direct messages.
- **What is checked.** Everything here is plain text, shown as text only. The database refuses hidden or direction-changing characters, over-long text, and song links or cover pictures that are not on the music service's own servers, and it limits how often one person can post, heart, comment or reply, to stop spam. Times (when a note expires, when a message was read) are set by the server, not by your device.
- **What is never stored:** a history of what you listen to (hearting a song is the one exception, above), the text of notes after they expire, or anything about people who merely look.
- **Turn it off** by choosing *Nobody* for notes, deleting your note, taking back your hearts, deleting the messages you received, or deleting your account.

## 3a. Anonymous usage statistics (everyone, with or without an account)

pact counts how its features are used, so we can see what works and what breaks. This is **on by default**, it is **separate from your account**, and you can **switch it off** at any time. The first time pact runs in a browser it shows a short notice in a corner of the page (it does not block anything) with a one-click **Turn off** — with or without an account, and **nothing is counted or sent before that notice has been shown**.

- **What is counted.** An *event* is a name and, for a few, one short value from a fixed list: that a page was opened (which page), that a tool was opened (which one), that a note or task was created or finished, that a focus session started or ended (and its length in broad steps), that a style, light/dark mode, search-bar effect, roundness, wallpaper kind or home layout was chosen (which), that Now playing was switched on or shared (and whether with communities or everyone — never what you play), that Discover or the Camera was opened, that a quick capture was saved (note, task or draft), that you signed in (with GitHub, Google or email), that a community or party was created or joined, that a heart, comment or message was sent, and that an error happened (its class, such as `TypeError`, and the name of the script file — never its message). The complete list is in the source file `src/lib/analytics/events.ts` (pact's source code is public on GitHub) and explained in `docs/METRICS.md`.
- **What is never counted:** anything you write or type; your searches; the addresses or titles of web pages; the text or titles of notes, tasks and messages; names, files or pictures; which community, room or song; your IP address; your browser's user-agent string; the sites you visit.
- **Sent with each event:** a random *install ID* (made the first time pact runs — not derived from your device, your name or your browser profile), a random *session ID* for the tab, pact's version, the browser family (Chrome-type or Firefox), your browser's language (just "en") and your time zone's name (such as "Asia/Kolkata"). The time of an event is set by our server, not your device. **While you are signed in, our server also attaches your account ID** to the events (it takes it from your sign-in; pact never sends it), so that a person who uses pact on three computers counts as one person, and someone who browses as a guest and then signs in is not counted twice.
- **Where it goes, and for how long.** Straight to this project's own Supabase database over HTTPS — no analytics company, no third-party script, no cookie. Individual events are deleted after **90 days** (sooner if the volume is unusually high); daily totals, which are only counts, are kept. A record of which anonymous ID was active on which day (with no event details) is kept for 120 days. If your account is deleted, the events attached to it are deleted too, and the random install ID is cut off from your account (the anonymous counts under that ID stay, with nothing to say who it was).
- **Who can see it.** Only the owner of this project, through a dashboard that checks their account on the server. Nobody else — no other pact user, and no one using pact's public key — can read, change or delete any of it.
- **Your IP address.** pact does not store it. Like any web service, Supabase's infrastructure logs record each request's IP address, country and city for security and debugging, separately from this data and under Supabase's own retention; we use them only to investigate abuse.
- **Turn it off.** Settings → Your data → *Anonymous usage statistics*. Without an account (Settings needs one) use the same switch on the sign-in screen, or press ⌘K and type "statistics". Turning it off empties anything waiting to be sent and sends nothing from then on. It also stays off if you use *Erase everything*.
- **Why we do this (legal basis).** Our legitimate interest in keeping pact working and improving it, done as lightly as we can: counts, not content. You can object at any time by switching it off.

## 3b. Reports and moderation

Communities, notes, comments and profiles are places where people can post things. To keep them safe, pact has a **Report** button on community messages, on people, on notes and comments, and on communities. Using it is optional and needs an account.

- **What a report contains:** what you reported (a message, a person, a note, a comment, a private reply or a community), the reason you chose from a list, any note you add (up to 500 characters), a copy of the reported text or name cut to at most **1,000 characters** (so it can still be judged if the original is edited or deleted), which account filed it, and when. You can't report yourself, and there is a daily limit to stop abuse of the button.
- **Who reads reports:** only we do, in a private dashboard that checks on the server that the account asking is ours. Reports are not shown to community members, and **the person you reported is never told that you reported them or who you are.** If we act (for example we remove a message or an account), they may see the result, never who reported.
- **How long they are kept:** a report we have **resolved is deleted after 180 days**. A report still open is kept until we have handled it. **Reports you filed are deleted with your account.** A report *about* something you posted is not deleted when you delete your account — it is kept as the stored copy of the text only, with no link left to your account, under the same rules.
- **What we do with them:** remove content, warn or ban people, and, where the law requires it (for example sexual content involving children), report to the authorities. Using the Report button to harass someone, or filing false reports again and again, can itself get an account restricted (see the Terms).
- **Why:** to keep people safe and to meet our legal duties (§8a). Separately, the moderators of a Community can hide a message in their own community, as described in §3.

## 3c. Feature switches

When pact starts, and then **at most every 10 minutes while a pact page is visible**, it asks our Supabase project for a short **public list of on/off switches**: a few feature names (Communities, Activity, GIFs, Discover, watch parties, Now playing, and whether new sign-ups are open), each on or off, and a feature with no entry counts as on. It lets us switch a feature off from our side if it breaks, is abused, or a store or the law requires it.

- **It is an anonymous request and the answer has no personal data**: the answer is the same for everyone. If you are signed in, your sign-in token is attached only because pact attaches it to every request it makes while one is stored; the answer does not depend on it. Like any web request it reaches Supabase's servers, whose infrastructure logs see its IP address (see *Your IP address* in §3a). The request is made with or without an account, because sign-up has to know before anyone is signed in.
- **The last answer is kept on your device** (in the browser's local storage as `pact-flags`, and in the extension's storage as `flags:cache` so that the YouTube script and the background worker can read it without a request of their own), for up to a week. It is used straight away at the next start and while you are offline. It is configuration of ours, not data about you, so *Erase everything* leaves it (uninstalling pact removes it).
- **It only turns features on or off in the interface.** It never downloads or runs code: a switch can only change something that is already inside the extension (§5).

## 3d. Online widgets on a custom Home

If you have an account you can arrange your own Home and add widgets to it. Most work entirely on your device. A few show something from the internet, and **only if you add one** does your browser ask that service, directly and not through us. Each says in its settings which address it asks and what it sends. We never see these requests or their answers.

| Widget | Service it asks | What it sends |
| --- | --- | --- |
| Weather, and the place search of Sun & moon | Open-Meteo (`api.open-meteo.com`, `geocoding-api.open-meteo.com`, `air-quality-api.open-meteo.com`), or OpenWeather (`api.openweathermap.org`) with your own key | The place name you type and the coordinates of the place you pick. pact never asks your browser where you are |
| Currency | Frankfurter (`api.frankfurter.dev`) | The currencies you chose |
| Crypto | CoinGecko (`api.coingecko.com`) | The coins you follow or search for, and your key if you attached one |
| Stocks | Finnhub (`finnhub.io`) | The shares you follow or search for, and your key |
| Hacker News | `hacker-news.firebaseio.com` | Which list you chose |
| On this day | Wikipedia (`api.wikimedia.org`), and `upload.wikimedia.org` for pictures | Today's date |
| Rocket launches | The Space Devs (`ll.thespacedevs.com`) | Nothing about you |
| GitHub | `api.github.com`, and `avatars.githubusercontent.com` for the profile picture | The username you enter, and your token if you attached one |
| Todoist | `api.todoist.com` | Your token, and the tasks you add or tick off in the widget |
| Trending films | TMDB (`api.themoviedb.org`), and `image.tmdb.org` for posters | Your key, films or series, day or week |

As with any request, the service sees your IP address and browser type; pact sends no cookies and no Referer header, and handles the answer under the service's own privacy policy. The last answers are kept on your device so a new tab does not ask again each time. Remove the widget and the requests stop.

## 4. Who else sees some of your data

| Who | When | What they receive |
| --- | --- | --- |
| Supabase | You are signed in | The data in §3, because they host it |
| Supabase | Always, unless you switch it off | The anonymous usage counts in §3a (they host our database); their own infrastructure logs also record each request's IP address and country, separately |
| Supabase | When pact starts, and at most every 10 minutes while a pact page is visible | A plain request for the public list of feature switches (§3c); the answer holds no personal data |
| GitHub or Google | You choose to sign in with them | The fact that you are signing in to pact. They don't receive your notes or messages |
| KLIPY | You search for or view a GIF | Search words (via our server) and, when you view a GIF, that browser's request |
| YouTube (Google) | You use VibeParty, or open the toolbar popup on a YouTube video | The ordinary requests your browser already makes to YouTube, and a request for a video's thumbnail from YouTube's image server |
| The publishers of the feeds you follow | You use Discover | Our server downloads the feeds, so they see its address, not yours; when you open a story, your browser loads its pictures directly from them (no Referer header), so they see your IP address and that a picture was requested |
| Your browser's search engine | You search from Home | Your search text |
| The services of online widgets (weather, currency, crypto, stocks, news, GitHub, Todoist, films, launches) | You add one of those widgets to a custom Home | What the table in §3d says, straight from your browser |
| The music services (Spotify, YouTube, SoundCloud, Apple, Deezer, Tidal) | You use Now playing and look at someone's "Listening now" row, or at a note or message that carries a song | The ordinary request for a cover image from their own image servers (no Referer header). They are not told you use pact, and receive nothing you wrote |
| Authorities and others | The law requires it, or someone's safety is at risk | Only what is necessary: for example a report of sexual content involving children, or a valid legal order. We tell the person affected unless the law forbids it |
| Email delivery service | You request an email sign-in code | Your email address. **TODO(owner): name the provider, if email sign-in is enabled** |

We never sell, rent or trade your data, and we don't share it for advertising.

**Limited Use.** pact's use of the data it handles follows the Chrome Web Store User Data Policy, including its Limited Use requirements: we use data only to provide and improve the features described here; we don't transfer it except to run the service (the providers above), to follow the law, for security, or in a merger or sale (below); we never use it for ads, or to decide on credit or lending; and people at pact read it only for the reasons in §3 (a report, abuse, a security incident, the law, or your consent).

**If pact is ever sold or merged,** your data could move to the new owner, which would have to keep to this policy. We would tell you in pact first, ask for your agreement where the stores' rules or the law require it, and you could delete your account before the change.

## 5. What pact does not do

- No third-party analytics, no advertising, no tracking pixels and no crash-reporting service. pact's own anonymous usage counts (§3a) include the class of an error and the script it came from, never the message, and can be switched off.
- No third-party scripts or fonts: everything is bundled in the extension, so pact loads no code from the web to draw your tab (an online widget you add yourself fetches its data, §3d).
- No reading of your browsing history beyond your browser's own "most visited" list, which is read on your device to draw Home tiles and never uploaded.
- No content on pages other than youtube.com — and, only if you turn on Now playing and allow it, the six music players listed in §3, where only the track being played is read. No reading of what you type or view elsewhere.
- No remote code: the extension runs only the code it shipped with. Data comes from the network (your account, the feature switches in §3c, the widgets in §3d), but never instructions or scripts to run.
- No selling, renting or trading of data, and no use of it for advertising, credit or lending decisions.
- No end-to-end encryption: pact does not claim it (§3).

## 6. Permissions, and why

| Permission | Why pact needs it |
| --- | --- |
| `storage` | Remember who you are in VibeParty (a copy of your account's display name, @username and picture file name, removed when you sign out) and the panel's settings, and keep a party running when the browser pauses the extension's background worker; pass your Now playing choices (on/off, who may see it, paused) from the page to the background worker, and what is playing to the page; keep the random anonymous install ID for the usage counts (§3a) |
| `topSites` | Show your most-visited sites as tiles on Home (read on your device, never uploaded) |
| `favicon` | Draw site icons from the browser's local cache, instead of asking a third-party icon service |
| `search` | Run your Home searches with your default search engine |
| `alarms` | Fire the focus timer even when no pact tab is open |
| `notifications` | Tell you when a focus session or break ends while pact isn't in front |
| `identity` | Open the GitHub or Google sign-in window. It does not give pact access to your browser profile or email |
| `offscreen` | Keep a live VibeParty connection (and, if you share it, your Now playing track) running in a hidden extension page, because the browser stops the background worker when it is idle. The page shows nothing and reads nothing from other sites |
| `scripting` | Now playing: add pact's small music-tab script to the music players, at the moment you turn the feature on, and remove it when you turn it off. No install warning, and it gives no access by itself |
| Access to `www.youtube.com` | The VibeParty panel, finding an open YouTube tab to start a party in, and — in the toolbar popup — reading the title and address of the YouTube video you are on |
| Optional access to `open.spotify.com`, `music.youtube.com`, `soundcloud.com`, `music.apple.com`, `www.deezer.com`, `tidal.com` | Now playing, only if you turn it on: read the title, artist, album and cover of the track playing in a tab on those sites. Not requested at install — the browser asks when you flip the switch, and you can take it back at `chrome://extensions` or by turning the switch off |

Beyond permissions, the extension replaces your new-tab page, adds a toolbar button and an optional keyboard shortcut (you can change it at `chrome://extensions/shortcuts`) that opens the quick-capture popup, and adds the `pact` keyword to the address bar.

## 7. How long we keep things

- Data on your device stays until you erase it or uninstall.
- Anonymous usage events: up to 90 days (sooner under unusually high volume). Daily totals hold only counts and are kept; the record of which anonymous ID was active on which day lasts 120 days (§3a).
- Account data stays until you delete your account or the thing yourself (a note, a message, a community). **When you delete your account it is removed from our live database at once** (§8); a copy can remain in a database backup until that backup expires — **TODO(owner): state the backup period, which depends on the Supabase plan in use (some plans keep none)** — and nothing in a backup is used for anything but restoring the service.
- Reports: one we have resolved is deleted after 180 days; one still open is kept until it is handled; reports you filed are deleted with your account (§3b).
- The feature-switch list (§3c) is public and holds no personal data; the last answer is kept on your device for up to a week.
- Supabase's own infrastructure logs (request, IP address, country) are kept under Supabase's retention, not ours.
- Link-preview results are cached for about a week before they are refreshed.
- A live VibeParty room exists only while people are in it; its chat and queue are held in memory and aren't stored.
- Your Now playing track exists only while you are playing and sharing it (one row, refreshed about every 30 seconds, visible for at most 2 minutes after the last refresh); there is no history.
- An Activity note lasts 24 hours (then it is invisible at once and deleted from the database soon after); a heart lasts until it is taken back or its note is replaced, expires or is deleted; a comment lasts as long as its note; an activity message (a like, comment or reply you received) lasts until you delete it or either account is deleted; your mute and block list lasts until you remove someone from it or either account is deleted.

## 8. Your choices

- **Look at and change** your profile any time in Settings.
- **Switch off anonymous usage statistics:** Settings → Your data → *Anonymous usage statistics* — or, with no account, on the sign-in screen or by pressing ⌘K and typing "statistics" (§3a).
- **Export** what's on your device: Settings → Your data → Export downloads a backup file (chat attachments and a video wallpaper aren't included). It includes your notes and your profile as they are on this device. For a copy of anything else we hold about you (for example your community messages or Activity), write to the contact address.
- **Report** a message, person, note, comment or community with the Report button next to it (§3b). **Block or mute** someone from their card (§3).
- **Erase** what's on your device: Settings → Your data → Erase everything. Notes in your account sync back the next time you sign in.
- **Share less, or nothing:** Settings → Profile → Now playing: *Share with* (Nobody / My communities / Everyone), *Pause sharing*, or turn *Detect music in this browser* off. Pausing and choosing Nobody remove your track straight away.
- **Share less, or nothing, in Activity:** Settings → Profile → *Who can see my notes* (Nobody / My communities / Everyone). Choosing Nobody deletes your note, and its comments and hearts, straight away. You can also delete your note, take back a heart, delete a comment on your note, and delete the activity messages you received, at any time. Mute or block someone from their card, and review the list in Settings → Profile → *Muted and blocked*.
- **Delete** individual notes, messages, boards and communities whenever you like.
- **Delete your account** from inside pact: Settings → *Delete my account*. You confirm by typing your @username, and it can't be undone. It removes your profile (name, @username, bio, social links and picture) and its private part (your email), your notebooks and notes, your community memberships, reactions and read marks, the files you uploaded, your Activity (your note, hearts, comments, and the activity messages you sent or received), your mute and block list, your Now playing row, the reports you filed, and the anonymous usage events attached to your account — and it erases pact's data on that browser. **Your messages in communities are erased, not just hidden**: their text and attachments are blanked and their author is removed, but the empty message stays so other people's replies to it still make sense (they show "a deleted message"). If you are the **admin of a Community that has other members**, pact asks you to hand the admin role to another member first; a Community where you are the only member is deleted with you. Files are removed from storage first; if one can't be removed at that moment (for example you closed the browser), it is queued and we remove it by hand — a profile picture stays reachable through its unguessable link until then. Deleting your account does not touch your GitHub or Google account. If you can't open pact, write to the contact address from the email address of your account and we will do it for you after checking it is you; **TODO(owner): the reply time you can promise for requests sent by email (the legal limit is one month in the EU and the UK)**.
- **Your rights** (access, correction, deletion, objection and more) are in §8a.

## 8a. Your rights, legal bases and international transfers

**Your rights.** Depending on where you live (for example the EU, the UK or California) you may have the right to access your data and get a copy, to correct it, to delete it, to restrict or object to how it is used, to move it to another service, to withdraw consent you gave, and to complain to your data-protection authority. Most of these you can do yourself in pact (§8); for the rest write to the contact address and we will respond within the time the law requires. We don't sell or share personal data for advertising, and we don't treat you differently for using your rights.

**Why we may use your data (legal bases).**

| For | Basis |
| --- | --- |
| Running your account, notes, Communities, Activity and the other features you use | Providing the service you asked for (our Terms) |
| Anonymous usage counts (§3a) | Our legitimate interest in keeping pact working and improving it — you can object by switching it off |
| Reports, moderation, stopping abuse and security (§3b) | Our legitimate interest in keeping people safe, and our legal duties |
| Answering the authorities (§4) | A legal obligation |
| Now playing, the camera and optional site access | Your consent, given in your browser's permission prompt and withdrawn at any time |

**Where your data goes.** pact is run from **TODO(owner): country**. Its Supabase project is hosted in **TODO(owner): region** (§3). Supabase, GitHub, Google and KLIPY are companies that may process data in other countries, including the United States. Where the law requires safeguards for such transfers we rely on the providers' data-processing terms and, where they apply, the EU Standard Contractual Clauses. **TODO(owner): confirm which safeguards you have in place, and have a lawyer read this section for the countries you launch in.**

## 9. Security

Connections use HTTPS. Every table that holds personal data has row-level security, so the database itself enforces that people can only read what they're allowed to; the reports dashboard (§3b) and the usage dashboard (§3a) check on the server that the account asking is ours. Only a public (publishable) key is bundled in the extension; no secret keys are. Community attachments are private and opened through short-lived links. No system is perfectly secure, so please use a sign-in method you trust.

## 10. Children

pact is for people who are **13 or older** — or older where your country sets a higher age for using online services without a parent's permission (it is 16 in some countries). It is not directed at younger children and we don't knowingly collect their data. Please don't create an account or join a Community if you are younger. If you believe a child has an account, or has given us personal data, contact us and we'll delete it.

## 11. Changes

If this policy changes in a way that matters — above all if pact starts to collect something new, shares data in a new way, or adds ads or payments — we will update the date at the top and tell you inside pact and in the store listing's release notes **before** the change applies to you, and ask for your consent again where the law requires it. Smaller edits (wording, fixes) just update the date. The date at the top always shows the current version.

## 12. Contact

**TODO(owner): replace with a real address — privacy@pact.example is a placeholder.**
