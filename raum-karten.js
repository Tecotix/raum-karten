/*
 * Raum-Karten für Home Assistant
 * --------------------------------------------------------------
 * Zwei Karten für die Kartenauswahl ("Nach Karte"):
 *   - custom:raum-uebersicht-card     Inhalt eines Raums, aus einem Bereich
 *   - custom:geraete-uebersicht-card  Haushaltsgeräte, aus einem Label
 *
 * Die Karten sind nur der INHALT. Sie lassen sich
 * in eine m3-popup-card packen, direkt auf ein Dashboard legen oder in
 * jede andere Karte, die Karten aufnimmt:
 *
 *   type: custom:m3-popup-card
 *   hash: "#wohn-esszimmer"
 *   cards:
 *     - type: custom:raum-uebersicht-card
 *       area: wohn_esszimmer
 * Benötigt (HACS): m3-cards   (auto-entities wird NICHT mehr gebraucht)
 *
 * Installation über HACS (benutzerdefiniertes Repository, Typ "Dashboard")
 * oder von Hand: Datei nach /config/www/ kopieren und unter
 * Einstellungen → Dashboards → ⋮ → Ressourcen als JavaScript-Modul
 * (/local/raum-karten.js) eintragen. Siehe README.md.
 */
const VERSION = "1.3.0";

// Werte sicher in einen Jinja-String '...' setzen
const q = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const b = (v) => (v ? "true" : "false");
// Listen/Objekte als Jinja-Literal (JSON ist gültiges Jinja)
const j = (v) => JSON.stringify(v ?? null).replace(/[{]%/g, "{ %").replace(/%[}]/g, "% }");

// Wartet, bis ein Custom Element registriert ist (mit Zeitlimit)
const waitDefined = (tag, ms = 10000) =>
  Promise.race([
    customElements.whenDefined(tag),
    new Promise((res) => setTimeout(res, ms)),
  ]);

// HA lädt seine eigenen Karten (vertical-stack, grid) erst bei Bedarf.
// Vorher einmal anstoßen und warten, sonst fehlt ihnen noch setConfig.
let _preload;
const preload = (helpers) =>
  (_preload ??= (async () => {
    for (const type of ["vertical-stack", "grid"]) {
      try { helpers.createCardElement({ type, cards: [] }); } catch (e) { /* egal */ }
    }
    await Promise.all([
      waitDefined("hui-vertical-stack-card"),
      waitDefined("hui-grid-card"),
    ]);
  })());

// ------------------------------------------------------------------
//  Jinja-Templates (aus raum-popup.yaml / haushaltsgeraete-popup.yaml)
// ------------------------------------------------------------------
const ROOM_TPL = (c) => `{#- ================= Einstellungen ================= -#}
{%- set area = '${q(c.area)}' -%}
{%- set raum_icon = '${q(c.raum_icon)}' -%}
{%- set exclude_label = '${q(c.exclude_label)}' -%}
{#- Zusätzliche Abschnitte (laufen sonst zentral über die Navigation) -#}
{%- set zeige_medien = ${b(c.zeige_medien)} -%}
{%- set zeige_geraete = ${b(c.zeige_geraete)} -%}             {#- Sauger, Schlösser, Ventile ... -#}
{#- Geräte mit diesem Label laufen zentral (Navigation "Geräte")
    und werden im Raum nicht noch einmal gezeigt -#}
{%- set zentral_label = '${q(c.zentral_label)}' -%}
{%- set mit_schaltern = ${b(c.mit_schaltern)} -%}            {#- switch / input_boolean im Licht-Abschnitt -#}

{#- ================= Entitäten sammeln ================= -#}
{%- set excl = label_entities(exclude_label)
      + (label_devices(exclude_label) | map('device_entities') | sum(start=[])) -%}
{%- set ns = namespace(items=[]) -%}
{%- for e in area_entities(area) | reject('in', excl) | reject('is_hidden_entity') -%}
  {%- if state_attr(e, 'friendly_name') is not none -%}
    {%- set ns.items = ns.items + [{'id': e, 'd': e.split('.')[0],
          'name': state_attr(e, 'friendly_name'),
          'dc': state_attr(e, 'device_class') or ''}] -%}
  {%- endif -%}
{%- endfor -%}
{%- set all = ns.items | sort(attribute='name') -%}

{%- set lights   = all | selectattr('d', 'in', ['light'] + (['switch', 'input_boolean'] if mit_schaltern else []))
                       | map(attribute='id') | list -%}
{%- set covers   = all | selectattr('d', 'eq', 'cover') | map(attribute='id') | list -%}
{%- set scenes   = all | selectattr('d', 'in', ['scene', 'script']) | map(attribute='id') | list -%}
{%- set climates = all | selectattr('d', 'eq', 'climate') | map(attribute='id') | list -%}
{%- set fans     = all | selectattr('d', 'in', ['fan', 'humidifier']) | map(attribute='id') | list -%}
{%- set players  = all | selectattr('d', 'eq', 'media_player') | map(attribute='id') | list -%}
{%- set zentral = label_entities(zentral_label)
      + (label_devices(zentral_label) | map('device_entities') | sum(start=[])) -%}
{%- set geraete  = all | selectattr('d', 'in', ['vacuum', 'lock', 'valve', 'lawn_mower', 'water_heater'])
                       | map(attribute='id') | reject('in', zentral) | list -%}
{%- set temp  = all | selectattr('d', 'eq', 'sensor') | selectattr('dc', 'eq', 'temperature') | map(attribute='id') | list -%}
{%- set feuchte = all | selectattr('d', 'eq', 'sensor') | selectattr('dc', 'eq', 'humidity') | map(attribute='id') | list -%}
{%- set fenster = all | selectattr('d', 'eq', 'binary_sensor')
                      | selectattr('dc', 'in', ['door', 'window', 'opening', 'garage_door']) | map(attribute='id') | list -%}
{%- set praesenz = all | selectattr('d', 'eq', 'binary_sensor')
                       | selectattr('dc', 'in', ['occupancy', 'presence', 'motion']) | map(attribute='id') | list -%}

{%- set out = namespace(c=[]) -%}

{#- ================= Kopf ================= -#}
{#- Die Unterzeile ist ein Live-Template der Karte selbst: sie aktualisiert
    sich ohne dass das Popup neu aufgebaut wird. -#}
{%- set teile = [] -%}
{%- if temp | count > 0 -%}
  {%- set teile = teile + ["{{ states('" ~ temp[0] ~ "') | float(0) | round(1) }} °C"] -%}
{%- endif -%}
{%- if feuchte | count > 0 -%}
  {%- set teile = teile + ["{{ states('" ~ feuchte[0] ~ "') | float(0) | round(0) | int }} %"] -%}
{%- endif -%}
{%- set lampen = all | selectattr('d', 'eq', 'light') | map(attribute='id') | list -%}
{%- if lampen | count > 0 -%}
  {%- set teile = teile + ["{% set n = " ~ lampen ~ " | select('is_state', 'on') | list | count %}"
        ~ "{{ 'Alle Lichter aus' if n == 0 else (n ~ (' Licht an' if n == 1 else ' Lichter an')) }}"] -%}
{%- endif -%}
{%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'style': 'card',
      'title': area_name(area), 'icon': raum_icon,
      'subtitle': teile | join(' · ')}] -%}

{#- Hinweis-Chips: erscheinen nur, solange etwas offen ist bzw. jemand da ist -#}
{%- set hinweis = namespace(b=[]) -%}
{%- for e in fenster -%}
  {%- set hinweis.b = hinweis.b + [{'entity': e, 'icon': 'mdi:window-open-variant',
        'color': 'amber', 'show_state': false, 'visible': {'value': 'on'},
        'tap_action': {'action': 'more-info'}}] -%}
{%- endfor -%}
{%- if praesenz | count > 0 -%}
  {%- set hinweis.b = hinweis.b + [{'entity': praesenz[0], 'name': 'Jemand da',
        'icon': 'mdi:account', 'color': 'green', 'show_state': false,
        'visible': {'value': 'on'}, 'tap_action': {'action': 'more-info'}}] -%}
{%- endif -%}
{%- if hinweis.b | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-chip-buttons-card', 'wrap': true,
        'frameless': true, 'buttons': hinweis.b}] -%}
{%- endif -%}

{#- ================= Szenen ================= -#}
{%- if scenes | count > 0 -%}
  {%- set chips = namespace(b=[]) -%}
  {%- for e in scenes -%}
    {%- set chips.b = chips.b + [{'entity': e, 'show_state': false}] -%}
  {%- endfor -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-chip-buttons-card', 'wrap': true,
        'frameless': true, 'buttons': chips.b}] -%}
{%- endif -%}

{#- ================= Licht ================= -#}
{%- if lights | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'style': 'status',
        'title': 'Licht', 'icon': 'mdi:lightbulb-group', 'color': '#f0c46e',
        'count_entities': lights,
        'action': {'name': 'Alle aus', 'icon': 'mdi:lightbulb-off',
          'tap_action': {'action': 'perform-action', 'perform_action': 'homeassistant.turn_off',
                         'target': {'entity_id': lights}}}}] -%}
  {%- set l = namespace(c=[]) -%}
  {%- for e in lights -%}
    {%- if e.startswith('light.') -%}
      {%- set l.c = l.c + [{'type': 'custom:m3-light-card', 'entity': e, 'compact': true,
            'show_color_temp': false, 'shape_by_state': true}] -%}
    {%- else -%}
      {%- set l.c = l.c + [{'type': 'custom:m3-button-card', 'entity': e, 'shape_by_state': true}] -%}
    {%- endif -%}
  {%- endfor -%}
  {%- set out.c = out.c + [{'type': 'grid', 'square': false,
        'columns': 1 if lights | count == 1 else 2, 'cards': l.c}] -%}
{%- endif -%}

{#- ================= Beschattung ================= -#}
{%- if covers | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'title': 'Beschattung',
        'icon': 'mdi:window-shutter', 'color': '#85b7eb'}] -%}
  {%- if covers | count == 1 -%}
    {%- set out.c = out.c + [{'type': 'custom:m3-cover-card-mini', 'entity': covers[0]}] -%}
  {%- else -%}
    {%- set out.c = out.c + [{'type': 'custom:m3-cover-card', 'mode': 'group',
          'entities': covers, 'show_master': true}] -%}
  {%- endif -%}
{%- endif -%}

{#- ================= Klima (Thermostate + Lüfter) ================= -#}
{%- if climates | count + fans | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'title': 'Klima',
        'icon': 'mdi:thermostat', 'color': '#e57368'}] -%}
  {%- set k = namespace(c=[]) -%}
  {%- for e in climates -%}
    {%- set k.c = k.c + [{'type': 'custom:m3-climate-card-mini', 'entity': e, 'shape_by_state': true}] -%}
  {%- endfor -%}
  {%- for e in fans -%}
    {%- set k.c = k.c + [{'type': 'custom:m3-button-card', 'entity': e,
          'shape_by_state': true, 'show_slider': e.startswith('fan.')}] -%}
  {%- endfor -%}
  {%- set out.c = out.c + [{'type': 'grid', 'square': false,
        'columns': 1 if k.c | count == 1 else 2, 'cards': k.c}] -%}
{%- endif -%}

{#- ================= Optional: Medien ================= -#}
{%- if zeige_medien and players | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'title': 'Medien',
        'icon': 'mdi:speaker', 'color': '#b39ddb'}] -%}
  {%- set m = {'type': 'custom:m3-media-card', 'entity': players[0],
        'playing_layout': 'mini', 'hide_when_idle': false} -%}
  {%- if players | count > 1 -%}{%- set m = dict(m, players=players[1:]) -%}{%- endif -%}
  {%- set out.c = out.c + [m] -%}
{%- endif -%}

{#- ================= Optional: Geräte ================= -#}
{%- if zeige_geraete and geraete | count > 0 -%}
  {%- set out.c = out.c + [{'type': 'custom:m3-heading-card', 'title': 'Geräte',
        'icon': 'mdi:devices', 'color': '#81c784'}] -%}
  {%- set g = namespace(c=[]) -%}
  {%- for e in geraete -%}
    {%- if e.startswith('vacuum.') -%}
      {%- set g.c = g.c + [{'type': 'custom:m3-vacuum-card', 'entity': e, 'layout': 'compact'}] -%}
    {%- else -%}
      {%- set g.c = g.c + [{'type': 'custom:m3-button-card', 'entity': e, 'shape_by_state': true}] -%}
    {%- endif -%}
  {%- endfor -%}
  {%- set out.c = out.c + [{'type': 'grid', 'square': false,
        'columns': 1 if g.c | count == 1 else 2, 'cards': g.c}] -%}
{%- endif -%}

{{- out.c -}}
`;

const DEV_TPL = (c) => `{#- ================= Einstellungen ================= -#}
{%- set titel = '${q(c.titel)}' -%}
{%- set geraete_label = '${q(c.geraete_label)}' -%}
{%- set exclude_label = '${q(c.exclude_label)}' -%}
{#- Nicht verfügbare Geräte (unavailable/unknown) anzeigen? -#}
{%- set offline_zeigen = ${b(c.offline_zeigen)} -%}
{#- Räume, in die ein Saugroboter geschickt werden kann (Bereichs-IDs).
    saug_raeume gilt für alle Sauger; saug_raeume_je_geraet überschreibt
    das pro Sauger, z. B. {'vacuum.roborock_s8': ['kueche', 'bad']} -#}
{%- set saug_raeume = ${j(c.saug_raeume)} -%}
{%- set saug_raeume_je_geraet = ${j(c.saug_raeume_je_geraet)} -%}

{#- Muster (Regex auf die Entitäts-ID) – bei Bedarf erweitern -#}
{%- set m_status   = '(operation_state|operating_state|machine_state|job_state|run_state|program_state|programmstatus|betriebszustand|betriebsstatus|_status$|_state$|_zustand$)' -%}
{%- set m_rest     = '(remaining|finish|completion|end_time|time_left|fertig|restzeit|_ende|verbleib)' -%}
{%- set m_drucker_status = '(print_status|druckstatus|printer_state|printer_status|current_state)' -%}
{%- set m_drucker = '(print_status|druckstatus|print_progress|druckfortschritt|printer_state|nozzle|duese|düse|duse)' -%}
{%- set m_hersteller = '(bambu|prusa|creality|elegoo|anycubic|octoprint|moonraker|klipper|snapmaker|qidi|flashforge)' -%}
{%- set m_verschleiss = '(filter|brush|buerste|bürste|mop|sensor_dirty|dirty|consumable|wartung|maintenance|strainer|dust_bag|beutel)' -%}
{%- set m_progress = '(progress|fortschritt)' -%}
{%- set m_programm = '(program|programm|cycle|course)' -%}
{%- set m_modus    = '(_mode$|_modus$)' -%}
{%- set m_knopf    = '(start|stop|pause|resume|fortsetzen)' -%}

{#- Status-Texte und Farben (gelten für alle Geräte) -#}
{%- set regeln = [
  {'regex': '^(run|running|läuft|in_progress|inprogress|active|washing|drying|rinsing|spinning|cleaning|mowing|heating|printing)$',
   'label': 'Läuft', 'color': '#81c784'},
  {'regex': '^(prepare|preparing|slicing)$', 'label': 'Vorbereitung', 'color': '#81c784'},
  {'regex': 'pause', 'label': 'Pausiert', 'color': '#f0c46e'},
  {'regex': '^(finished|finish|end|done|beenden|fertig|complete|completed)$', 'label': 'Fertig', 'color': '#85b7eb'},
  {'regex': '(delay|scheduled|programmed|timer)', 'label': 'Geplant', 'color': '#b39ddb'},
  {'regex': '(error|fault|fail|fehler)', 'label': 'Fehler', 'color': '#e57368'},
  {'value': 'offline', 'label': 'Offline', 'color': 'grey'},
  {'value': 'returning', 'label': 'Fährt zurück', 'color': '#b39ddb'},
  {'value': 'docked', 'label': 'Angedockt', 'color': 'grey'},
  {'regex': '^(ready|idle|standby|inactive|none)$', 'label': 'Bereit', 'color': 'grey'},
  {'value': 'on', 'label': 'An', 'color': '#81c784'},
  {'value': 'off', 'label': 'Aus', 'color': 'grey'},
] -%}

{#- ================= Geräte sammeln ================= -#}
{%- set excl     = label_entities(exclude_label) -%}
{%- set excl_dev = label_devices(exclude_label) -%}
{%- set devs = (label_devices(geraete_label)
                + (label_entities(geraete_label) | map('device_id') | reject('none') | list))
             | unique | reject('in', excl_dev) | list -%}

{%- set rang = namespace(l=[]) -%}
{%- for d in devs -%}
  {#- Entitäten des Geräts (ohne versteckte, deaktivierte, no_dboard) -#}
  {%- set en = namespace(l=[]) -%}
  {%- for e in device_entities(d) | reject('in', excl) | reject('is_hidden_entity') -%}
    {%- if state_attr(e, 'friendly_name') is not none -%}
      {%- set en.l = en.l + [{'id': e, 'd': e.split('.')[0],
            'dc': state_attr(e, 'device_class') or '',
            'u': state_attr(e, 'unit_of_measurement') or ''}] -%}
    {%- endif -%}
  {%- endfor -%}
  {%- set sen = en.l | selectattr('d', 'eq', 'sensor') | list -%}

  {#- 3D-Drucker? (Hersteller oder typische Entitäten) -#}
  {%- set drucker = (device_attr(d, 'manufacturer') or '') | lower is search(m_hersteller)
        or (sen | selectattr('id', 'search', m_drucker) | list | count > 0) -%}

  {#- Status-Entität: Drucker-Status > Sauger/Mäher > Status-Sensor > Klima/Boiler > Enum-Sensor > Schalter > irgendein Sensor -#}
  {%- set kand = ((sen | selectattr('id', 'search', m_drucker_status) | map(attribute='id') | list) if drucker else [])
        + (en.l | selectattr('d', 'in', ['vacuum', 'lawn_mower']) | map(attribute='id') | list)
        + (sen | selectattr('id', 'search', m_status) | map(attribute='id') | list)
        + (en.l | selectattr('d', 'in', ['water_heater', 'climate', 'humidifier', 'fan']) | map(attribute='id') | list)
        + (sen | selectattr('dc', 'eq', 'enum') | map(attribute='id') | list)
        + (en.l | selectattr('d', 'eq', 'switch') | map(attribute='id') | list)
        + (sen | map(attribute='id') | list) -%}

  {%- if kand | count > 0 -%}
    {%- set status = kand[0] -%}
    {%- set st = states(status) | lower -%}
    {%- if st is search('^(run|running|läuft|in_progress|inprogress|active|washing|drying|rinsing|spinning|cleaning|mowing|heating|printing|prepare|preparing|slicing)$') -%}
      {%- set r = 0 -%}
    {%- elif st is search('(pause|delay|scheduled|programmed|returning)') -%}
      {%- set r = 1 -%}
    {%- elif st is search('^(finished|finish|end|done|beenden|fertig|complete|completed)$') -%}
      {%- set r = 2 -%}
    {%- elif st in ['unavailable', 'unknown'] -%}
      {%- set r = 4 -%}
    {%- else -%}
      {%- set r = 3 -%}
    {%- endif -%}

    {%- set name = device_attr(d, 'name_by_user') or device_attr(d, 'name') -%}
    {%- set c = {'type': 'custom:m3-appliance-card', 'entity': status, 'name': name,
          'states': regeln, 'layout': ['progress', 'selects', 'buttons', 'chips'],
          'collapsible': true, 'default_collapsed': true, 'collapse_memory': 'session',
          'fold_when_idle': true, 'shape_by_state': true, 'active_fill': true} -%}
    {%- if drucker -%}{%- set c = dict(c, icon='mdi:printer-3d') -%}{%- endif -%}

    {#- Fortschritt + Restzeit -#}
    {%- set rest = sen | selectattr('id', 'search', m_rest)
          | rejectattr('id', 'search', m_verschleiss)
          | selectattr('id', 'ne', status) | list -%}
    {%- set rest = (rest | selectattr('dc', 'in', ['timestamp', 'duration']) | list)
                 + (rest | selectattr('u', 'in', ['min', 'h', 's']) | list) -%}
    {%- set proz = sen | selectattr('u', 'eq', '%') | selectattr('id', 'search', m_progress) | list -%}
    {%- if rest | count > 0 or proz | count > 0 -%}
      {%- set p = {} -%}
      {%- if proz | count > 0 -%}{%- set p = dict(p, percentage_entity=proz[0].id) -%}{%- endif -%}
      {%- if rest | count > 0 -%}{%- set p = dict(p, remaining_entity=rest[0].id) -%}{%- endif -%}
      {%- set c = dict(c, progress=p) -%}
    {%- endif -%}

    {#- Programm-Auswahl (eine Zeile) -#}
    {%- set sel = (en.l | selectattr('d', 'in', ['select', 'input_select']) | selectattr('id', 'search', m_programm) | list)
                + (en.l | selectattr('d', 'in', ['select', 'input_select']) | selectattr('id', 'search', m_modus) | list) -%}
    {%- if sel | count > 0 -%}
      {%- set c = dict(c, selects=[{'entity': sel[0].id, 'label': 'Programm', 'icon': 'mdi:format-list-bulleted'}]) -%}
    {%- endif -%}

    {#- Knöpfe: Start / Pause / Fortsetzen / Stop (Stop mit Rückfrage) -#}
    {%- set kn = namespace(l=[]) -%}
    {%- for b in en.l | selectattr('d', 'eq', 'button') | selectattr('id', 'search', m_knopf) -%}
      {%- if kn.l | count < 3 -%}
        {%- if b.id is search('stop') -%}
          {%- set kn.l = kn.l + [{'entity': b.id, 'icon': 'mdi:stop', 'color': 'red',
                'tap_action': {'action': 'perform-action', 'perform_action': 'button.press',
                               'target': {'entity_id': b.id},
                               'confirmation': {'text': name ~ ' wirklich stoppen?'}}}] -%}
        {%- elif b.id is search('pause') -%}
          {%- set kn.l = kn.l + [{'entity': b.id, 'icon': 'mdi:pause', 'color': 'amber'}] -%}
        {%- else -%}
          {%- set kn.l = kn.l + [{'entity': b.id, 'icon': 'mdi:play', 'color': 'green'}] -%}
        {%- endif -%}
      {%- endif -%}
    {%- endfor -%}
    {%- if kn.l | count > 0 -%}{%- set c = dict(c, buttons=kn.l) -%}{%- endif -%}

    {#- Chips: Leistung, Energie, Akku, Tür -#}
    {%- set ch = namespace(l=[], ro=[]) -%}
    {%- for art in [
          {'dom': 'sensor', 'dc': 'power', 'name': 'Leistung', 'icon': 'mdi:flash'},
          {'dom': 'sensor', 'dc': 'energy', 'name': 'Energie', 'icon': 'mdi:counter'},
          {'dom': 'sensor', 'dc': 'battery', 'name': 'Akku', 'icon': 'mdi:battery'},
          {'dom': 'binary_sensor', 'dc': 'door', 'name': 'Tür', 'icon': 'mdi:door'}] -%}
      {%- set t = en.l | selectattr('d', 'eq', art.dom) | selectattr('dc', 'eq', art.dc)
            | selectattr('id', 'ne', status) | list -%}
      {%- if t | count > 0 -%}
        {%- set chip = {'entity': t[0].id, 'name': art.name, 'icon': art.icon,
              'tap_action': {'action': 'more-info'}} -%}
        {%- if art.dc == 'door' -%}
          {%- set chip = dict(chip, states=[{'value': 'on', 'label': 'Offen', 'color': 'amber'},
                                           {'label': 'Zu', 'color': 'green'}]) -%}
        {%- endif -%}
        {%- set ch.l = ch.l + [chip] -%}
        {#- Für die Liste: dieselben Chips, aber ohne Tipp-Aktion (nur Anzeige) -#}
        {%- set ch.ro = ch.ro + [dict(chip, tap_action={'action': 'none'})] -%}
      {%- endif -%}
    {%- endfor -%}
    {%- if drucker -%}
      {%- for art in [
            {'m': '(nozzle|duese|düse|duse)', 'name': 'Düse', 'icon': 'mdi:printer-3d-nozzle-heat'},
            {'m': '(bed|bett)', 'name': 'Bett', 'icon': 'mdi:radiator'}] -%}
        {%- set t = sen | selectattr('dc', 'eq', 'temperature') | selectattr('id', 'search', art.m)
              | rejectattr('id', 'search', '(target|ziel)') | list -%}
        {%- if t | count > 0 -%}
          {%- set chip = {'entity': t[0].id, 'name': art.name, 'icon': art.icon,
                'tap_action': {'action': 'more-info'}} -%}
          {%- set ch.l = ch.l + [chip] -%}
          {%- set ch.ro = ch.ro + [dict(chip, tap_action={'action': 'none'})] -%}
        {%- endif -%}
      {%- endfor -%}
    {%- endif -%}
    {%- if ch.l | count > 0 -%}{%- set c = dict(c, chips=ch.l) -%}{%- endif -%}

    {#- Detail-Popup beim Antippen: die passende m3-Gerätekarte -#}
    {%- set dom = status.split('.')[0] -%}
    {%- if drucker and status.startswith('sensor.') -%}
      {#- 3D-Drucker: m3-printer-card findet Kamera, Temperaturen, AMS ... selbst -#}
      {%- set detail = {'type': 'custom:m3-printer-card', 'entity': status,
            'layout': 'appliance'} -%}
    {%- elif dom == 'vacuum' -%}
      {%- set detail = {'type': 'custom:m3-vacuum-card', 'entity': status} -%}
      {%- set rr = saug_raeume_je_geraet.get(status, saug_raeume) -%}
      {%- if rr | count > 0 -%}
        {%- set detail = dict(detail, rooms=rr) -%}
      {%- endif -%}
    {%- elif dom == 'climate' -%}
      {%- set detail = {'type': 'custom:m3-climate-card', 'entity': status} -%}
    {%- elif dom == 'humidifier' -%}
      {%- set detail = {'type': 'custom:m3-humidifier-card', 'entity': status} -%}
    {%- else -%}
      {#- Haushaltsgerät: die volle Gerätekarte, aufgeklappt, mit Chips als Kacheln
          und darunter der Stromverlauf der letzten 12 Stunden -#}
      {%- set voll = dict(c, collapsible=false, chip_style='tile', active_fill=false) -%}
      {%- set pw = en.l | selectattr('d', 'eq', 'sensor') | selectattr('dc', 'eq', 'power') | list -%}
      {%- if pw | count > 0 -%}
        {%- set detail = {'type': 'vertical-stack', 'cards': [voll,
              {'type': 'history-graph', 'title': 'Leistung', 'hours_to_show': 12,
               'entities': [pw[0].id]}]} -%}
      {%- else -%}
        {%- set detail = voll -%}
      {%- endif -%}
    {%- endif -%}
    {%- set c = dict(c, popup={'title': name, 'size': 'normal', 'content': detail}) -%}

    {#- In der Liste nur ANZEIGE: keine Programmwahl, keine Knöpfe,
        Chips ohne Tipp-Aktion. Bedient wird im Detail-Popup.
        Sauger/Mäher zeigen keinen Fortschritt (kein Programmlauf). -#}
    {%- set c = dict(c, layout=(['chips'] if dom in ['vacuum', 'lawn_mower'] else ['progress', 'chips']),
          selects=[], buttons=[], chips=ch.ro) -%}

    {%- if r < 4 or offline_zeigen -%}
      {%- set rang.l = rang.l + [{'r': r, 'n': name | lower, 'c': c}] -%}
    {%- endif -%}
  {%- endif -%}
{%- endfor -%}

{#- ================= Ausgabe ================= -#}
{%- set liste = rang.l | sort(attribute='n') | sort(attribute='r') -%}
{%- set laufen = liste | selectattr('r', 'eq', 0) | list | count -%}
{%- set fertig = liste | selectattr('r', 'eq', 2) | list | count -%}
{%- set info = [liste | count ~ (' Gerät' if liste | count == 1 else ' Geräte')]
      + ([laufen ~ ' läuft' if laufen == 1 else laufen ~ ' laufen'] if laufen > 0 else [])
      + ([fertig ~ ' fertig'] if fertig > 0 else []) -%}
{%- set kopf = {'type': 'custom:m3-heading-card', 'style': 'card', 'title': titel,
      'icon': 'mdi:washing-machine', 'subtitle': info | join(' · ')} -%}
{{- [kopf] + (liste | map(attribute='c') | list) -}}
`;

// ------------------------------------------------------------------
//  Gemeinsame Basis: rendert das Jinja-Template direkt über die
//  HA-Verbindung (wie auto-entities, nur ohne dessen Umweg) und
//  zeigt das Ergebnis als vertikalen Stapel.
// ------------------------------------------------------------------
class BaseContentCard extends HTMLElement {
  // Wichtig: im Konstruktor KEINE Attribute/Styles setzen. Sonst bricht
  // document.createElement() ab und HA bekommt ein Element ohne setConfig
  // ("n.setConfig is not a function"). Der Stil kommt in connectedCallback.

  setConfig(config) {
    const c = { ...this.constructor.defaults, ...config };
    this.constructor.validate(c);
    this._config = c;
    this._template = this.constructor.template(c);
    this._subscribe();
  }

  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (this._card) this._card.hass = h;
    if (first) this._subscribe();
  }
  get hass() { return this._hass; }

  set preview(v) { this._preview = v; if (this._card) this._card.preview = v; }
  set editMode(v) { this._editMode = v; if (this._card) this._card.editMode = v; }
  set layout(v) { this._layout = v; if (this._card) this._card.layout = v; }

  connectedCallback() {
    this.style.display = "block";
    this._subscribe();
  }
  disconnectedCallback() { this._unsubscribe(); }

  getCardSize() { return this._card?.getCardSize?.() ?? 6; }
  getGridOptions() { return { columns: 12, rows: "auto" }; }

  // Template bei HA abonnieren; HA schickt bei jeder relevanten Änderung neu
  async _subscribe() {
    if (!this._hass?.connection || !this._template || !this.isConnected) return;
    if (this._subTemplate === this._template) return;
    await this._unsubscribe();
    const tpl = this._template;
    this._subTemplate = tpl;
    try {
      this._unsub = this._hass.connection.subscribeMessage(
        (msg) => { if (this._subTemplate === tpl) this._onResult(msg); },
        { type: "render_template", template: tpl, strict: false, report_errors: true },
      );
      await this._unsub;
    } catch (e) {
      this._subTemplate = undefined;
      this._showError("Template-Fehler: " + (e?.message || e));
    }
  }

  async _unsubscribe() {
    const u = this._unsub;
    this._unsub = undefined;
    this._subTemplate = undefined;
    if (u) { try { (await u)(); } catch (e) { /* schon weg */ } }
  }

  async _onResult(msg) {
    if (msg?.error) {
      if (msg.level === "ERROR") this._showError("Template-Fehler: " + msg.error);
      return;
    }
    let cards = msg?.result;
    if (typeof cards === "string") {
      try { cards = JSON.parse(cards); } catch (e) { cards = []; }
    }
    if (!Array.isArray(cards)) cards = [];
    const key = JSON.stringify(cards);
    if (key === this._key) return;
    this._key = key;

    if (cards.length === 0) {
      this._card = undefined;
      if (this._preview || this._editMode) {
        const hint = document.createElement("ha-alert");
        hint.alertType = "info";
        hint.textContent = "Nichts gefunden – prüfe Bereich bzw. Label.";
        this.replaceChildren(hint);
      } else {
        this.replaceChildren();
      }
      return;
    }

    const helpers = await window.loadCardHelpers();
    await preload(helpers);
    if (key !== this._key) return; // inzwischen neueres Ergebnis
    const cfg = { type: "vertical-stack", cards };
    if (this._card && typeof this._card.setConfig === "function") {
      this._card.setConfig(cfg);
      return;
    }
    const el = helpers.createCardElement(cfg);
    el.addEventListener("ll-rebuild", (ev) => {
      ev.stopPropagation();
      this._card = undefined;
      const k = this._key;
      this._key = undefined;
      this._onResult({ result: JSON.parse(k) });
    });
    if (this._hass) el.hass = this._hass;
    for (const p of ["preview", "editMode", "layout"]) {
      if (this["_" + p] !== undefined) el[p] = this["_" + p];
    }
    this.replaceChildren(el);
    this._card = el;
  }

  _showError(text) {
    this._card = undefined;
    this._key = undefined;
    const err = document.createElement("ha-alert");
    err.alertType = "error";
    err.textContent = text;
    this.replaceChildren(err);
  }
}

// ------------------------------------------------------------------
//  Raum-Übersicht
// ------------------------------------------------------------------
class RaumUebersichtCard extends BaseContentCard {
  static defaults = {
    raum_icon: "mdi:home-outline",
    exclude_label: "no_dboard",
    zentral_label: "haushaltsgeraet",
    zeige_geraete: true,
    zeige_medien: false,
    mit_schaltern: false,
  };

  static validate(c) {
    if (!c.area) throw new Error("Bitte einen Bereich (area) wählen.");
  }

  static template(c) {
    return ROOM_TPL(c);
  }

  static getStubConfig(hass) {
    const area = Object.keys(hass?.areas || {})[0] || "";
    return { area };
  }

  static getConfigElement() {
    return document.createElement("raum-uebersicht-card-editor");
  }
}

// ------------------------------------------------------------------
//  Haushaltsgeräte-Übersicht
// ------------------------------------------------------------------
class GeraeteUebersichtCard extends BaseContentCard {
  static defaults = {
    titel: "Haushaltsgeräte",
    geraete_label: "haushaltsgeraet",
    exclude_label: "no_dboard",
    offline_zeigen: false,
    saug_raeume: [],
    saug_raeume_je_geraet: {},
  };

  static validate(c) {
    if (!c.geraete_label) throw new Error("Bitte ein Label für die Geräte wählen.");
  }

  static template(c) {
    return DEV_TPL(c);
  }

  static getStubConfig() {
    return { geraete_label: "haushaltsgeraet" };
  }

  static getConfigElement() {
    return document.createElement("geraete-uebersicht-card-editor");
  }
}

// ------------------------------------------------------------------
//  Visuelle Editoren (ha-form)
// ------------------------------------------------------------------
const norm = (s) =>
  String(s || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "");
const normPlain = (s) =>
  String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");

class BaseEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._render(); }
  set hass(h) {
    this._hass = h;
    if (!this._labelsLoading && h?.callWS) {
      this._labelsLoading = true;
      h.callWS({ type: "config/label_registry/list" })
        .then((labels) => { this._labels = labels; this._render(); })
        .catch(() => {});
    }
    this._render();
  }

  // Label-Felder als Auswahlliste mit den Labels aus HA (Name sichtbar,
  // gespeichert wird die ID). Eigene Eingabe bleibt möglich.
  _schema() {
    const fields = this.constructor.labelFields;
    const options = (this._labels || [])
      .map((l) => ({ value: l.label_id, label: l.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const map = (items) => items.map((it) => {
      if (it.schema) return { ...it, schema: map(it.schema) };
      if (!fields.includes(it.name)) return it;
      return {
        ...it,
        selector: options.length
          ? { select: { options, custom_value: true, mode: "dropdown" } }
          : { text: {} },
      };
    });
    return map(this.constructor.schema);
  }

  // "Haushaltsgerät", "haushaltsgeraet" oder "haushaltsgerat" -> echte Label-ID
  _labelId(value) {
    if (!value || !this._labels) return value;
    const hit =
      this._labels.find((l) => l.label_id === value) ||
      this._labels.find((l) => l.name === value) ||
      this._labels.find((l) => norm(l.name) === norm(value) || norm(l.label_id) === norm(value)) ||
      this._labels.find((l) => normPlain(l.name) === normPlain(value) || normPlain(l.label_id) === normPlain(value));
    return hit ? hit.label_id : value;
  }

  _render() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => this.constructor.labels[s.name]?.[0] ?? s.name;
      this._form.computeHelper = (s) => this.constructor.labels[s.name]?.[1];
      this._form.addEventListener("value-changed", (ev) => {
        const config = { ...ev.detail.value };
        for (const k of Object.keys(config)) {
          if (config[k] === "" || config[k] === undefined) delete config[k];
        }
        this._config = config;
        this.dispatchEvent(new CustomEvent("config-changed", {
          detail: { config }, bubbles: true, composed: true,
        }));
      });
      this.appendChild(this._form);
    }
    if (this._hass) this._form.hass = this._hass;
    this._form.schema = this._schema();
    const data = { ...this.constructor.card.defaults, ...this._config };
    let changed = false;
    for (const k of this.constructor.labelFields) {
      const id = this._labelId(data[k]);
      if (id !== data[k]) {
        data[k] = id;
        changed = true; // auch Voreinstellungen auf die echte ID setzen
      }
    }
    this._form.data = data;
    if (changed) {
      const config = { ...this._config };
      for (const k of this.constructor.labelFields) if (data[k] !== this.constructor.card.defaults[k] || k in config) config[k] = data[k];
      this._config = config;
      this.dispatchEvent(new CustomEvent("config-changed", {
        detail: { config }, bubbles: true, composed: true,
      }));
    }
  }
}

class RaumUebersichtCardEditor extends BaseEditor {
  static card = RaumUebersichtCard;
  static labelFields = ["exclude_label", "zentral_label"];
  static schema = [
    { name: "area", required: true, selector: { area: {} } },
    { name: "raum_icon", selector: { icon: {} } },
    {
      type: "grid", name: "", schema: [
        { name: "exclude_label", selector: { label: {} } },
        { name: "zentral_label", selector: { label: {} } },
      ],
    },
    {
      type: "grid", name: "", schema: [
        { name: "zeige_geraete", selector: { boolean: {} } },
        { name: "zeige_medien", selector: { boolean: {} } },
        { name: "mit_schaltern", selector: { boolean: {} } },
      ],
    },
  ];
  static labels = {
    area: ["Bereich", "Aus diesem Bereich setzt sich die Karte zusammen"],
    raum_icon: ["Icon"],
    exclude_label: ["Ausblenden mit Label", "Entitäten oder Geräte mit diesem Label werden ausgeblendet"],
    zentral_label: ["Zentrale Geräte", "Geräte mit diesem Label erscheinen nicht unter „Geräte“"],
    zeige_geraete: ["Geräte zeigen"],
    zeige_medien: ["Medien zeigen"],
    mit_schaltern: ["Schalter zeigen"],
  };
}

class GeraeteUebersichtCardEditor extends BaseEditor {
  static card = GeraeteUebersichtCard;
  static labelFields = ["geraete_label", "exclude_label"];
  static schema = [
    { name: "geraete_label", required: true, selector: { label: {} } },
    { name: "titel", selector: { text: {} } },
    {
      type: "grid", name: "", schema: [
        { name: "exclude_label", selector: { label: {} } },
        { name: "offline_zeigen", selector: { boolean: {} } },
      ],
    },
    { name: "saug_raeume", selector: { area: { multiple: true } } },
  ];
  static labels = {
    geraete_label: ["Geräte-Label", "Alle Geräte mit diesem Label erscheinen in der Karte"],
    titel: ["Titel"],
    exclude_label: ["Ausblenden mit Label", "Am Gerät: Gerät fehlt. An einer Entität: nur dieser Wert fehlt"],
    offline_zeigen: ["Nicht verfügbare Geräte zeigen"],
    saug_raeume: ["Räume für Saugroboter",
      "Diese Bereiche erscheinen in der Sauger-Karte zum Antippen. Pro Sauger abweichend: im Code-Editor saug_raeume_je_geraet"],
  };
}

// ------------------------------------------------------------------
//  Registrieren
// ------------------------------------------------------------------
const define = (name, cls) => {
  if (!customElements.get(name)) customElements.define(name, cls);
};
define("raum-uebersicht-card", RaumUebersichtCard);
define("geraete-uebersicht-card", GeraeteUebersichtCard);
define("raum-uebersicht-card-editor", RaumUebersichtCardEditor);
define("geraete-uebersicht-card-editor", GeraeteUebersichtCardEditor);

window.customCards = window.customCards || [];
for (const card of [
  {
    type: "raum-uebersicht-card",
    name: "Raum-Übersicht",
    description: "Alles für einen Raum: Licht, Beschattung, Klima, Szenen – baut sich aus dem Bereich auf. Ideal als Inhalt einer m3-popup-card.",
  },
  {
    type: "geraete-uebersicht-card",
    name: "Haushaltsgeräte-Übersicht",
    description: "Alle Geräte eines Labels: Status, Restzeit, Programm, Start/Stop. Ideal als Inhalt einer m3-popup-card.",
  },
]) {
  if (!window.customCards.some((c) => c.type === card.type)) {
    window.customCards.push({ ...card, preview: false, documentationURL: "" });
  }
}

console.info(`%c RAUM-KARTEN %c ${VERSION} `,
  "color:#fff;background:#6750a4;font-weight:700", "color:#6750a4;background:#eee");
