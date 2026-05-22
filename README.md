# Esports Discord Manager Bot

Deze bot regelt planning voor een esports Discord-server met aparte teams zoals **DL** en **DLx**.

Hij kan:

- DL en DLx apart instellen met eigen categorie, rol en kanalen.
- Beschikbaarheid vragen met emoji-reacties.
- Resultaten van beschikbaarheid tonen.
- Toernooien aanmaken in jullie bestaande serverstijl.
- Match/ronde-kanalen aanmaken onder het juiste toernooi.
- Matchstatus tonen met emoji:
  - 📅 moet gepland worden
  - ⏳ gepland
  - ✅ gespeeld
  - 📦 gearchiveerd
- Geplande matches posten in team algemeen, team agenda en matchkanaal.
- Reminders sturen voor matches.
- Toernooien archiveren.
- Een dashboard tonen met knoppen.
- Simpele normale tekst lezen in een regelkamer-kanaal en eerst om bevestiging vragen.

## Belangrijk over jullie serverindeling

Deze bot is gemaakt om van de rest van de server af te blijven.

Hij raakt dus niet aan:

```text
Management
Informatie
Intake
eSports
War Feeds
Closed
```

De bot gebruikt alleen wat je zelf instelt via `/setup-team`:

```text
DL eSports
DL eSports X
toernooi-categorieen die de bot zelf maakt
```

Discord ondersteunt geen echte categorie-in-categorie structuur. Daarom kan een toernooi niet letterlijk in `DL eSports` of `DL eSports X` hangen. De bot zet een nieuwe toernooi-categorie direct rond de juiste teamcategorie en houdt de naam duidelijk in jullie stijl:

```text
DL King Cup🏆
DL x Pharmaholix Cup🏆
```

Standaard maakt de bot in een toernooi alleen een informatiekanaal en matchkanalen, bijvoorbeeld:

```text
📜・pc-informatie
⏳・dlx-vs-team-ro256
```

Hij maakt dus niet automatisch extra algemene serverkanalen aan.

## Discord rechten

Voor de invite-link vink je aan:

### Scopes

```text
bot
applications.commands
```

### Bot permissions

```text
Kanalen bekijken
Berichten sturen
Berichtgeschiedenis lezen
Embedded links
Bestanden bijvoegen
Slashopdrachten gebruiken
Kanalen beheren
Berichten beheren
Reacties toevoegen
Rollen vermelden
```

Voor het regelkamer-kanaal met normale tekst moet in de Discord Developer Portal ook aan staan:

```text
Message Content Intent
```

Zonder die intent werken de slash commands nog steeds, maar leest de bot geen normale tekst in `#bot-regelkamer`.

## Railway variables

Zet deze in Railway:

```text
DISCORD_TOKEN=...
DISCORD_CLIENT_ID=...
DISCORD_GUILD_ID=...
ALLOWED_ROLE_IDS=...
CONTROL_CHANNEL_ID=...
ENABLE_CONTROL_CHANNEL_TEXT=true
TIMEZONE=Europe/Amsterdam
DEFAULT_REMINDER_MINUTES=1440,60,15
REGISTER_COMMANDS_ON_START=true
```

Naamstijl volgens jullie server:

```text
TOURNAMENT_CATEGORY_FORMAT_DL=DL [Tournament]🏆
TOURNAMENT_CATEGORY_FORMAT_DLX=DL x [Tournament]🏆
TOURNAMENT_INFO_CHANNEL_FORMAT=📜・[Short]-informatie
CREATE_TOURNAMENT_PLANNING_CHANNEL=false
MATCH_CHANNEL_FORMAT=[StatusEmoji]・[TeamSlug]-vs-[Opponent]-[Round]
```

Optioneel, maar aanbevolen voor Railway:

```text
DATABASE_URL=...
PGSSL=false
```

Zonder database gebruikt de bot lokale JSON-opslag. Dat is prima om te testen, maar op Railway kan lokale opslag verdwijnen bij herstart/redeploy. Met Railway Postgres blijven teams, toernooien en reminders betrouwbaar bewaard.

## Eerste setup

1. Start de bot.
2. Stel de server in:

```text
/setup-server regelkamer:#bot-regelkamer archief_marker:Archief tijdzone:Europe/Amsterdam
```

3. Stel DL in:

```text
/setup-team team:DL categorie:"DL eSports" rol:@DL algemeen:#💬・chat agenda:#📜・line-up beschikbaarheid:#🕰️・beschikbaarheid
```

4. Stel DLx in:

```text
/setup-team team:DLx categorie:"DL eSports X" rol:@DLx algemeen:#💬・x-chat agenda:#🗓️・x-agenda beschikbaarheid:#🕰️・x-beschikbaarheid
```

5. Open het dashboard:

```text
/dashboard
```

## Belangrijkste commands

### Beschikbaarheid

```text
/availability-create team:DL tijden:
maandag 20:00
dinsdag 20:30
woensdag 21:00
```

De bot zet automatisch emoji's klaar:

```text
1️⃣ Maandag 20:00
2️⃣ Dinsdag 20:30
3️⃣ Woensdag 21:00
❌ Ik kan niet
```

Resultaten bekijken:

```text
/availability-results team:DL
```

### Toernooi maken

```text
/tournament-create team:DL naam:King Cup info:Alles over dit toernooi komt hier.
```

### Match/ronde maken

```text
/match-create team:DL toernooi:King Cup tegenstander:TeamX ronde:W1
```

De bot maakt dan een kanaal zoals:

```text
📅-dl-vs-teamx-w1
```

### Match plannen

Gebruik bij voorkeur dit datumformaat:

```text
dd-mm-jjjj uu:mm
```

Voorbeeld:

```text
/match-schedule match_id:m_abc123 datum_tijd:24-05-2026 20:00 roster:Speler1, Speler2, Speler3
```

De bot:

- hernoemt het kanaal naar ⏳
- post de planning in het matchkanaal
- post de planning in het algemene teamkanaal
- post de planning in de teamagenda
- zet reminders klaar

### Match gespeeld

```text
/match-played match_id:m_abc123 resultaat:2-1 winst
```

De bot hernoemt het kanaal naar ✅.

### Toernooi archiveren

```text
/tournament-archive team:DL toernooi:King Cup
```

De bot hernoemt de categorie naar archief en zet hem bij de archief-marker als die is ingesteld.

## Regelkamer met normale tekst

Als `CONTROL_CHANNEL_ID` is ingesteld, kun je in dat kanaal normale tekst typen.

Voorbeelden:

```text
Beschikbaarheid DL:
maandag 20:00
dinsdag 20:30
woensdag 21:00
```

```text
Maak toernooi King Cup aan voor DL
```

```text
Match DL King Cup W1 tegen TeamX
```

```text
We zijn uitgeschakeld voor toernooi King Cup DL
```

De bot voert dit niet meteen uit. Hij toont eerst:

```text
Bevestigen
Annuleren
```

Pas na bevestigen maakt hij kanalen of wijzigt hij dingen.

## Dashboardknoppen

`/dashboard` toont knoppen:

```text
Vernieuwen
DL
DLx
Reminders
Beschikbaarheid DL
Beschikbaarheid DLx
Toernooi DL
Toernooi DLx
Match DL
Match DLx
```

De beschikbaarheids-, toernooi- en matchknoppen openen een formulier.

## Upload naar GitHub/Railway

Upload deze bestanden naar een nieuwe GitHub repository:

```text
index.js
config.js
commands.js
storage.js
register-commands.js
package.json
README.md
.env.example
.gitignore
```

Railway start command:

```text
npm start
```

Na een deploy zou in de logs moeten staan:

```text
Slash commands geregistreerd voor deze Discord-server.
Ingelogd als ...
```
