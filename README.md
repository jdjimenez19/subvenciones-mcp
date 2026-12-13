# Subvenciones MCP · Accounting Spain

Servidor MCP de solo lectura para consultar convocatorias de subvenciones de España desde Codex, OpenClaw y otros clientes compatibles con stdio. Consulta la BDNS a través de la API pública del [buscador de Accounting Spain](https://www.accountingspain.com/subvenciones/). Cada resultado enlaza a la ficha oficial. Requiere conexión a internet. Puedes usar Node.js por stdio, el adaptador Python o el endpoint HTTP. No requiere cuenta ni clave de API.

## Instalación

Clona este repositorio y entra en su directorio.

```sh
git clone https://github.com/jdjimenez19/subvenciones-mcp.git
cd subvenciones-mcp
```

### Node.js por stdio

Con Node.js 22 o posterior, instala las dependencias desde el lockfile. El proceso ejecuta las siete herramientas en tu equipo y consulta la API pública y los documentos de la BDNS directamente. Puedes trabajar desde cualquier directorio y prescindir de Python, uv y del endpoint MCP remoto.

```sh
npm ci
npm start --silent
```

El servidor espera mensajes MCP en stdin. stdout queda reservado para las respuestas del protocolo y stderr recibe los diagnósticos. Para conectar un cliente, deja que éste inicie su propio proceso. En Codex, ejecuta desde el directorio del repositorio y abre una sesión nueva:

```sh
codex mcp add subvenciones-node -- "$(command -v node)" "$PWD/stdio.mjs"
```

En OpenClaw con soporte MCP stdio, incorpora esta entrada a `mcp.servers`. Usa las rutas absolutas que devuelven `command -v node` y `pwd` en la máquina del Gateway. El usuario del Gateway debe poder ejecutar Node y leer la instalación, incluido `node_modules`.

```json
{
  "mcp": {
    "servers": {
      "subvenciones-node": {
        "command": "/ruta/a/node",
        "args": ["/ruta/a/subvenciones-mcp/stdio.mjs"]
      }
    }
  }
}
```

### Python por stdio

El adaptador Python reenvía las llamadas al endpoint MCP público. Si prefieres esta modalidad, instala [uv](https://docs.astral.sh/uv/) y registra el servidor existente en Codex:

```sh
codex mcp add subvenciones -- "$(command -v uv)" run --script "$PWD/mcp_subvenciones.py"
```

En OpenClaw usa la misma estructura JSON con `command` apuntando a uv y `args` igual a `["run", "--script", "/ruta/a/subvenciones-mcp/mcp_subvenciones.py"]`.

### Actualizar una instalación existente

Desde el directorio del repositorio:

```sh
git remote -v
git remote set-url origin https://github.com/jdjimenez19/subvenciones-mcp.git
git ls-remote origin HEAD
```

Si conservas la ruta local, no necesitas registrar de nuevo el adaptador stdio.
En Codex puedes comprobarlo con `codex mcp list` y `codex mcp get subvenciones`.
Si prefieres HTTP directo, en una instalación sin ese nombre registrado:

```sh
codex mcp add subvenciones --url https://www.accountingspain.com/subvenciones/mcp
```

En OpenClaw comprueba las rutas absolutas del script y del ejecutable seleccionado. En Codex Cloud y Cloudflare Workers Builds, si están vinculados a GitHub, comprueba el acceso al repositorio personal antes de cambiar la configuración. El dominio público no cambia con el traslado.

## Consultas

| Herramienta | Ejemplo de argumentos |
|---|---|
| `buscar_subvenciones` | `{"territorio":"ES62","administracion":"LOCAL","texto":"","pagina":0}` |
| `consultar_convocatoria` | `{"codigo_bdns":"945274"}` |
| `evaluar_encaje` | `{"codigo_bdns":"945384","perfil":{"actividad":"Actividades deportivas","proyecto":"Escuela deportiva"}}` |
| `preparar_solicitud` | `{"codigo_bdns":"945404"}` |
| `detectar_novedades` | `{"busqueda":{"territorio":"ES70","texto":"deporte"}}` |
| `verificar_plazos` | `{"codigo_bdns":"909747"}` |
| `buscar_oportunidades` | `{"territorio":"ES70","texto":"Certifícate","max_paginas":3}` |

### Plazos y cobertura en la versión 1.2

`verificar_plazos` conserva la ficha de la BDNS y distingue periodos de presentación, condiciones, zona horaria, fecha ordinaria y admisión penalizada. Comprueba los trámites enlazados de la sede de Canarias que identifica de manera inequívoca y reconoce plazos absolutos con hora peninsular en extractos enlazados del BOE. Para 909747, 909748, 902259 y 941865 comprueba también la identidad en el BOC. La regla de penalización de 932993 continúa limitada a la ficha contrastada. Una fecha `informado_bdns` procede del registro. Si las fuentes no permiten resolver el plazo se indica `por_verificar`. No se interpretan automáticamente todas las bases, ampliaciones ni calendarios de festivos. La fecha de un periodo no acredita el encaje del contrato ni el crédito disponible.

`buscar_oportunidades` devuelve `content`, `revisar`, `excluidas` y `cobertura`. El valor predeterminado de `plazo` es `abierto`. También admite `7`, `30`, `futuro` o texto vacío para todos los plazos. Los motivos de exclusión son heurísticos y no excluyen por defecto toda concesión directa. La búsqueda continúa por páginas vacías y deduplica por código dentro de cada llamada. Por defecto solicita hasta 3 páginas, configurable entre 1 y 10. Se detiene antes si consume el presupuesto de 44 peticiones o 42 segundos. Los fallos temporales admiten un reintento corto.

Para revisar más páginas, repetir los mismos filtros pasando `cobertura.siguiente_pagina` como `pagina` hasta que sea nula. Reintentar por separado las páginas de `paginas_con_error` con `max_paginas: 1`. Al concatenar llamadas, deduplicar por código BDNS. `completa` solo indica que esa llamada recorrió el listado desde cero sin errores. Revisar además `revisar`. Las fichas con periodo desconocido pueden incluir ejercicios anteriores. Una búsqueda territorial no incluye automáticamente las convocatorias de ámbito nacional.

### Filtros y seguimiento

En `buscar_subvenciones` puedes combinar `nominativas` (vacío, `excluir` o `solo`), `procedimiento` (`competitiva` o `directa`), `plazo` (`abierto`, `fin`, `futuro`, `bases`, `7` o `30`), `beneficiario` e `instrumento`. Estos dos últimos usan las etiquetas exactas de la BDNS. Los filtros avanzados se aplican a cada página del registro. Si sale vacía y `hasNext` es verdadero, continúa en la siguiente. El filtro de nominativas depende de su identificación en el título.

Para vigilar una búsqueda, guarda en tu cliente los objetos `busqueda` y `revision` que devuelve `detectar_novedades`. En la siguiente consulta pasa la misma `busqueda` y la revisión como `anterior`. Cada comparación cubre una página y vuelve a comprobar los códigos de la revisión anterior. Informa de incorporaciones a esa página y de cambios en plazos y metadatos de documentos oficiales. No programa alertas ni comprueba cambios silenciosos del contenido de webs externas.

El encaje compara un perfil anónimo con etiquetas oficiales y aporta citas de las bases para resolver cuestiones pendientes. La preparación de la solicitud analiza un PDF oficial adjunto de hasta 4 MB y las primeras 40 páginas. Puedes elegir otro adjunto con `documento`. Los escaneos, los textos ilegibles y las bases externas requieren revisión manual. Cada extracto incluye documento y página.

El ejemplo busca convocatorias locales en Murcia. El territorio vacío consulta todos los ámbitos. El código `ES` selecciona el ámbito nacional. El esquema de la herramienta incluye las comunidades y ciudades autónomas. La paginación comienza en cero. La búsqueda incluye histórico y concesiones nominativas. Verifica beneficiarios y plazos en las bases oficiales antes de solicitar una ayuda.

Los filtros y la consulta de búsqueda se transmiten a la API de Accounting Spain para consultar el registro público. Evita incluir datos privados. La disponibilidad depende de esa API y de la BDNS. La licencia MIT cubre el código del proyecto. La reutilización de los datos se rige por las [condiciones de la BDNS](https://www.infosubvenciones.es/bdnstrans/GE/es/avisolegal).

## Pruebas

Para ejecutar las pruebas locales de Node y de interpretación de plazos:

```sh
npm test
```

Las pruebas en directo requieren acceso a las fuentes públicas. La comparación de los tres transportes requiere también Node y el cliente MCP de Python:

```sh
uv run --with mcp==1.27.1 prueba_equivalencia.py
```

Para probar el adaptador Python:

```sh
uv run --with mcp==1.27.1 prueba.py
```

Para comprobar únicamente el transporte HTTP remoto y una búsqueda en Canarias:

```sh
uv run --with mcp==1.27.1 prueba_http.py
```

## Conexión remota

En un cliente compatible con MCP Streamable HTTP, añade la URL `https://www.accountingspain.com/subvenciones/mcp`. El servicio es público, de solo lectura y no necesita clave. Cada petición se procesa sin conservar sesión. El adaptador Python de stdio transmite las llamadas al mismo servidor remoto. Introduce únicamente perfiles anónimos.

Para reconstruir el módulo de Cloudflare Workers, ejecuta `npm ci` y `npm run build`. El archivo resultante es `dist/worker.mjs`. En Cloudflare Workers, configura un Worker de módulos con ese archivo como módulo principal, compatibilidad Node.js (`nodejs_compat`) y dominio personalizado. El servidor Python local sigue disponible como transporte stdio.
