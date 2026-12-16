# Raum-Karten für Home Assistant

Zwei Dashboard-Karten, die sich **von selbst zusammensetzen**. Du gibst nur
einen Bereich oder ein Label an, den Rest suchen sie sich aus Home Assistant.
Gedacht als Inhalt einer [`m3-popup-card`](https://github.com/j0sp0r/m3-cards),
funktionieren aber auch direkt auf jedem Dashboard.

| Karte | Typ | Baut sich auf aus |
| --- | --- | --- |
| **Raum-Übersicht** | `custom:raum-uebersicht-card` | einem **Bereich** (Area) |
| **Haushaltsgeräte-Übersicht** | `custom:geraete-uebersicht-card` | einem **Label** an Geräten |

Beide stehen nach der Installation im Dashboard-Editor unter
**Karte hinzufügen → Nach Karte** und haben einen visuellen Editor.

---

## Voraussetzungen

- Home Assistant **2024.8** oder neuer
- [**m3-cards**](https://github.com/j0sp0r/m3-cards) (über HACS), denn die Karten
  bestehen innen aus m3-Karten

`auto-entities` wird **nicht** gebraucht.

## Installation über HACS

1. HACS öffnen → oben rechts **⋮** → **Benutzerdefinierte Repositories**.
2. Die Adresse dieses Repositorys eintragen, z. B.
   `https://github.com/<dein-github-name>/raum-karten`,
   Typ **Dashboard** (früher „Lovelace“/„Plugin“) → **Hinzufügen**.
3. In HACS nach **Raum-Karten** suchen → **Herunterladen**.
4. Browser neu laden (Strg + F5). In der Companion-App: Einstellungen →
   Companion-App → Fehlerbehebung → Frontend-Cache zurücksetzen.

HACS trägt die Ressource (`/hacsfiles/raum-karten/raum-karten.js`) selbst ein.

> **Vorher von Hand eingebunden?** Dann den alten Eintrag unter
> Einstellungen → Dashboards → ⋮ → **Ressourcen** löschen
> (z. B. `/local/…/raum-karten.js`). Sind beide geladen, gewinnt die zuerst
> geladene Datei, und Updates aus HACS kommen nicht an.

Ob es geklappt hat: Browser-Konsole (F12) zeigt `RAUM-KARTEN <Version>`.

---

## Raum-Übersicht

```yaml
type: custom:raum-uebersicht-card
area: wohn_esszimmer
```

Zeigt nur, was zum Raum gehört. Jeder Abschnitt erscheint nur, wenn es dafür etwas gibt:

| Abschnitt | Inhalt |
| --- | --- |
| Kopf | Raumname, darunter live z. B. „21,7 °C · 48 % · 2 Lichter an“ |
| Hinweise | Chips nur bei Bedarf: offenes Fenster, jemand im Raum |
| Szenen | Szenen und Skripte als Chip-Reihe |
| Licht | `m3-light-card`, zwei nebeneinander, Knopf „Alle aus“ |
| Beschattung | eine `m3-cover-card` für alle Rollos |
| Klima | Thermostate (`m3-climate-card-mini`), Lüfter, Luftreiniger |
| Geräte | Sauger, Schlösser, Ventile … (ohne die zentral verwalteten, siehe `zentral_label`) |
| Medien | optional (`zeige_medien`) |

| Option | Standard | Beschreibung |
| --- | --- | --- |
| `area` | – | **Pflicht.** Bereichs-ID |
| `raum_icon` | `mdi:home-outline` | Icon im Kopf |
| `exclude_label` | `no_dboard` | Entitäten **oder Geräte** mit diesem Label werden ausgeblendet |
| `zentral_label` | `haushaltsgeraet` | Geräte mit diesem Label erscheinen nicht unter „Geräte“ |
| `zeige_geraete` | `true` | Abschnitt „Geräte“ |
| `zeige_medien` | `false` | Abschnitt „Medien“ |
| `mit_schaltern` | `false` | `switch`/`input_boolean` im Licht-Abschnitt. Geräte bringen oft Einstellungs-Schalter mit, die dann per `exclude_label` ausblenden |

## Haushaltsgeräte-Übersicht

```yaml
type: custom:geraete-uebersicht-card
geraete_label: haushaltsgeraet
```

Alle **Geräte** mit dem Label erscheinen als Zeile, laufende zuerst. Die Zeilen
sind **nur Anzeige** (Status, Restzeit, Fortschritt, Leistung, Akku …).
Antippen öffnet die passende m3-Karte zum Bedienen:

| Gerät | Detail-Karte |
| --- | --- |
| Saugroboter | `m3-vacuum-card` (mit Räumen, siehe `saug_raeume`) |
| 3D-Drucker (Bambu, Prusa, Klipper, OctoPrint …) | `m3-printer-card` |
| Klimagerät / Luftbefeuchter | `m3-climate-card` / `m3-humidifier-card` |
| alles andere | volle `m3-appliance-card` mit Programm, Start/Stop und Stromverlauf |

| Option | Standard | Beschreibung |
| --- | --- | --- |
| `geraete_label` | `haushaltsgeraet` | **Pflicht.** Label an den Geräten |
| `titel` | `Haushaltsgeräte` | Überschrift |
| `exclude_label` | `no_dboard` | Am Gerät: Gerät fehlt. An einer Entität: nur dieser Wert fehlt |
| `offline_zeigen` | `false` | Nicht verfügbare Geräte trotzdem zeigen |
| `saug_raeume` | `[]` | Bereichs-IDs, in die Saugroboter geschickt werden können |
| `saug_raeume_je_geraet` | `{}` | Pro Sauger abweichend, z. B. `{vacuum.mova: [bad, kueche]}` |

Damit das Schicken in Räume wirkt, müssen am Sauger selbst die Kartenabschnitte
Bereichen zugeordnet sein (Sauger-Entität → Zahnrad → „Kartenabschnitte
Bereichen zuordnen“).

---

## Als Popup mit m3-popup-card

```yaml
type: custom:m3-popup-card
hash: "#wohn-esszimmer"
cards:
  - type: custom:raum-uebersicht-card
    area: wohn_esszimmer
```

Geöffnet wird es von jedem Knopf mit `navigate` auf den Hash:

```yaml
type: custom:m3-button-card
name: Wohn-Esszimmer
icon: mdi:sofa
tap_action:
  action: navigate
  navigation_path: "#wohn-esszimmer"
```

Weitere Beispiele liegen in [`examples/`](examples/).

## Ausblenden mit `no_dboard`

Ein Label (Standard `no_dboard`) an einer **Entität** blendet nur diese aus,
an einem **Gerät** das ganze Gerät. Versteckte und deaktivierte Entitäten
fallen ohnehin weg.

## Fehlersuche

| Meldung / Problem | Lösung |
| --- | --- |
| Karte fehlt in der Kartenauswahl | Konsole (F12) prüfen: steht `RAUM-KARTEN`? Sonst Cache leeren, Ressource prüfen |
| „Nichts gefunden – prüfe Bereich bzw. Label“ | Bereichs-ID bzw. Label stimmt nicht, oder alles ist ausgeblendet |
| „Template-Fehler: …“ | Text der Meldung als Issue melden |
| Falscher Sensor als Status/Temperatur | Label `no_dboard` an diesen Sensor hängen |

## Neue Version veröffentlichen

1. In `raum-karten.js` die Zeile `const VERSION = "x.y.z";` erhöhen.
2. Committen und pushen.
3. Tag mit gleicher Nummer pushen: `git tag v1.3.1 && git push --tags`.

Der Workflow `release.yml` legt daraus ein GitHub-Release an. HACS zeigt dann
das Update an.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
