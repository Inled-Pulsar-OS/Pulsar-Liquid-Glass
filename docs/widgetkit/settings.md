# Settings guide

A widget declares what users can change in `widget.json`; the host draws the editor (**Edit Widget…**: right-click the
desktop widget, or **Edit…** in the Notification Centre gallery), stores the values and tells your code when they
change. You write no UI.

## Declaring

```json
"settings": [
  { "key": "city", "type": "text", "default": "Madrid", "maxLength": 40,
    "label": { "en": "City", "es": "Ciudad" }, "placeholder": { "en": "City name" } },
  { "key": "units", "type": "choice", "default": "c",
    "label": { "en": "Units" },
    "options": [ { "value": "c", "label": { "en": "Celsius" } }, { "value": "f", "label": { "en": "Fahrenheit" } } ] }
]
```

| Type | Value | Extra properties |
|---|---|---|
| `bool` | `true`/`false` | none |
| `int` | integer | `min`, `max`, `step` (min < max; default inside the range) |
| `number` | finite number | `min`, `max`, `step` |
| `choice` | one of the `options[].value` strings (at most 32 options) | `options` |
| `text` | string up to `maxLength` (default and cap 4096) | `maxLength`, `placeholder` |
| `color` | `#rrggbb` or `#rrggbbaa` | none |

Common: `key` (`^[a-z][a-zA-Z0-9_]{0,39}$`, unique), `type`, `label`, `description`, `default` (required; must be valid).
At most 32 settings. Unknown properties for a type are errors, so typos show up in `pulsar-widget validate`.

## Reading and reacting

```js
const city = host.settings.get('city');
const off = host.settings.onChange((key, value) => { if (key === 'city') reload(value); });
// in destroy(): off();
```

`get` always returns a valid value: the user's, or the default if theirs is missing or no longer valid (for example
after you narrowed a range in an update). `set` validates and throws on a bad value; a widget rarely needs it.

## Where it is stored

`~/.config/pulsar-widgets/<id>/settings.json` holds only the values that differ from the defaults, so changing a default
in an update reaches users who never touched the setting. It is plain JSON written atomically; editing it by hand (or
`pulsar-widget settings <id> set <key> <value>`) reaches the running widget within about a second (a file monitor).
Removing the widget keeps the file; `pulsar-widget remove --purge <id>` deletes it.

## From the terminal

```sh
pulsar-widget settings org.example.hello list
pulsar-widget settings org.example.hello get city
pulsar-widget settings org.example.hello set city Sevilla
pulsar-widget settings org.example.hello reset city
```

## Good practice

Keep settings few, name them as the user would ("Show seconds", not "useSecs"), give sensible defaults so the widget
works without opening the editor, and never put secrets in settings (they are plain text on disk).
