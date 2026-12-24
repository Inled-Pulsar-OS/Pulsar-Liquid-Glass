# Pulsar WidgetKit — borrador de especificación (v0)

Objetivo: que cualquiera pueda empaquetar un widget para Pulsar OS, instalarlo
con el gestor de paquetes y que aparezca donde el desarrollador haya decidido:
**escritorio** (`desktop`), **Centro de notificaciones** (`nc`) o **Centro de
control** (`cc`), y que el usuario lo vea en la galería "Editar widgets…" como
cualquier otro.

Estado: **borrador**; el cargador v1 para `desktop` y `nc` está implementado (`macos/lib/widgetkit.js`, `macos/widgets/pluginWidget.js`; en el centro, `pluginKit.js` del Notification Center); ejemplo real: `PKG/pulsar-widget-codexbar`. Sin implementar aún: `cc`, `settings` propios, `permissions` mostrados al instalar, CLI `pulsar-widget`. Colocación: escritorio = clave `plugin-widgets` (+ posiciones en `plugin-widget-positions`); centro = `nc-layout`. Lo que ya existe y sobre lo que se apoya:
`widgetRegistry.js` (registro único, hoy con la lista fija), `nc-layout` y
`bar-controls` (dónde está cada widget, en dconf), la galería con previews vivas
y los widgets "desacoplados" (`constructDetached`) que ya se alojan en otro sitio.

## 1. Paquete

Un widget es una carpeta con un manifiesto y un módulo ES:

```
/usr/share/pulsar-widgets/<id>/        (sistema, paquetes .pkg/.deb)
~/.local/share/pulsar-widgets/<id>/    (usuario)
├── widget.json
├── widget.js
├── icon.svg            (opcional, para la galería)
└── locale/es.json …    (opcional)
```

### `widget.json`

```json
{
  "spec": 1,
  "id": "org.ejemplo.reloj-mundial",
  "name": { "en": "World Clock", "es": "Reloj mundial" },
  "description": { "en": "Three cities", "es": "Tres ciudades" },
  "version": "1.2.0",
  "author": "Nombre <correo>",
  "license": "GPL-3.0-or-later",
  "entry": "widget.js",
  "hosts": {
    "desktop": { "size": [160, 160], "resizable": true },
    "nc":      { "size": "half" },
    "cc":      { "kind": "toggle", "span": 2 }
  },
  "category": "clock",
  "settings": "org.ejemplo.reloj-mundial.gschema.xml",
  "permissions": ["network", "dbus:org.freedesktop.UPower"]
}
```

* `hosts` lista **dónde puede vivir**; el desarrollador elige, el usuario decide
  entre esos. Un widget que solo declara `nc` no ofrece "+ Escritorio".
* `size` en `nc`: `half` (media fila), `full` (fila entera) o `[ancho, alto]`.
* `cc.kind`: `toggle` (pastilla), `circle` (botón redondo) o `slider`.
* `id` en formato DNS inverso; es la clave en `nc-layout`/`bar-controls`.

### `widget.js`

```js
export default {
  // host: {kind, size, settings, theme, ...}  (ver §2)
  create(host) {
    const actor = new St.Label({text: '…'});
    return {
      actor,                 // lo que se muestra
      refresh() {},          // opcional: el host lo llama cada pocos segundos
      destroy() {},          // opcional: limpiar timers/señales
    };
  },
};
```

El mismo `create()` se llama **una vez por sitio** (una instancia en el
escritorio y otra en el centro a la vez, sin compartir estado salvo `settings`).

## 2. API del host

Lo que recibe `create(host)`:

| campo | significado |
|---|---|
| `host.kind` | `'desktop'`, `'nc'` o `'cc'` |
| `host.size` | `[w, h]` en px lógicos que el host reserva; el actor debe adaptarse |
| `host.theme` | `{foreground, background, dark, accent}`; se actualiza con `host.onTheme(cb)` |
| `host.settings` | `Gio.Settings` del widget (si declaró esquema) |
| `host.onResize(cb)` | el host cambió el tamaño (p. ej. escala del centro) |
| `host.openPreferences()` | abre los ajustes del widget |
| `host.timer(sec, fn)` | temporizador que el host limpia al destruir (preferido) |

**El host aporta el cristal**: el widget no dibuja fondo glass ni controla el
arrastre; en el escritorio el host usa Liquid Glass, en el centro la tarjeta
(`quick-toggle`) y en el Centro de control el *pod*. Así el mismo widget se ve
nativo en los tres sitios y las regiones de cristal no se solapan.

## 3. Cómo lo cargan los anfitriones

1. Un único cargador (en Liquid Glass, junto al registro) escanea
   `pulsar-widgets/*/widget.json`, valida `spec`, `id` único y `hosts`, y
   **añade las entradas al registro** (mismo formato que las integradas:
   `id`, `size`, título, `hosts`).
2. La galería lee el registro: previews vivas (`create()` a media escala), botones
   por cada host declarado. Estado en dconf: `nc-layout`, la lista de escritorio
   (`desktop-widgets`) y `bar-controls`/`cc-layout`.
3. Cada anfitrión (Liquid Glass / NC / CC) pide al cargador `instance(id, hostKind)`
   y coloca `actor`; destruye con `destroy()`.
4. Errores aislados: si `create()` lanza, el host muestra una tarjeta vacía con el
   nombre y registra el fallo; nunca tumba el shell.

## 4. Instalación y empaquetado

* **Pacman/deb**: instalar en `/usr/share/pulsar-widgets/<id>/` (paquete
  `pulsar-widget-<nombre>`); el cargador observa el directorio y recarga sin
  cerrar sesión.
* **Usuario**: `pulsar-widget install ./reloj.pulsarwidget` (zip con la carpeta)
  descomprime en `~/.local/share/pulsar-widgets/`. `list`, `remove`, `validate`.
* Esquema dconf propio: el cargador compila el `.gschema.xml` del widget en un
  directorio de usuario sumado a `GSETTINGS_SCHEMA_DIR`.

## 5. Seguridad (importante)

Los widgets corren **dentro de gnome-shell**: un widget malicioso es código con
los permisos del usuario y puede colgar el shell. Por eso:

* `permissions` es obligatorio y se muestra al instalar (red, D-Bus, ficheros).
  En v0 es informativo (no hay sandbox real); no se promete aislamiento.
* Solo se instalan desde repositorios firmados o con confirmación explícita del
  usuario para paquetes locales.
* Un widget que falle N veces seguidas queda desactivado hasta que el usuario lo
  reactive.
* A medio plazo: renderizar widgets de terceros fuera del shell (proceso aparte
  que dibuja a un `Gtk`/textura compartida) para tener aislamiento de verdad.

## 6. Hoja de ruta propuesta

1. **v0 (interno)**: mover los widgets actuales al formato del manifiesto (los
   integrados pasan a ser paquetes de sistema) — valida la API sin terceros.
2. **v1**: cargador + `pulsar-widget` CLI + galería leyendo paquetes de terceros.
3. **v2**: widgets de Centro de control (`cc`) y de barra superior (`bar`).
4. **v3**: tienda/repositorio firmado y, si compensa, aislamiento por proceso.

## 7. Preguntas abiertas

* ¿Un widget puede declarar varios tamaños para `desktop` (pequeño/mediano/grande)
  como en macOS? Propuesta: `sizes: [{name, size}]` y el usuario elige.
* Datos compartidos (p. ej. el tiempo): ¿servicio central en el shell que los
  widgets consultan, para no hacer N peticiones iguales?
* Compatibilidad con los widgets de KDE ya portados (los relojes analógicos
  vienen de ahí): ¿un adaptador o se reescriben?
