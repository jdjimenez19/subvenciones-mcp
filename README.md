# Subvenciones MCP · Accounting Spain

Servidor MCP de solo lectura para consultar convocatorias de subvenciones de España desde Codex, OpenClaw y otros clientes compatibles con stdio. Consulta la BDNS a través de la API pública del [buscador de Accounting Spain](https://www.accountingspain.com/subvenciones/). Cada resultado enlaza a la ficha oficial. Requiere conexión a internet y [uv](https://docs.astral.sh/uv/). No requiere cuenta ni clave de API.

## Instalación

Clona este repositorio y entra en su directorio.

```sh
git clone https://github.com/jdjimenez19/subvenciones-mcp.git
cd subvenciones-mcp
```

En Codex, registra el servidor desde ese directorio y abre una sesión nueva.

```sh
codex mcp add subvenciones -- "$(command -v uv)" run --script "$PWD/mcp_subvenciones.py"
```

En una versión de OpenClaw con soporte MCP nativo, añade esta entrada a la sección existente de servidores MCP. Conserva los demás servidores y sustituye las dos rutas por las de tu instalación. El proceso que ejecuta OpenClaw necesita acceso a ambas rutas.

```json
{
  "mcp": {
    "servers": {
      "subvenciones": {
        "command": "/ruta/a/uv",
        "args": ["run", "--script", "/ruta/a/subvenciones-mcp/mcp_subvenciones.py"]
      }
    }
  }
}
```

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

En OpenClaw comprueba las rutas absolutas del script y de uv. En Codex Cloud y Cloudflare Workers Builds, si están vinculados a GitHub, comprueba el acceso al repositorio personal antes de cambiar la configuración. El dominio público no cambia con el traslado.

## Consultas

| Herramienta | Ejemplo de argumentos |
|---|---|
| `buscar_subvenciones` | `{"territorio":"ES62","administracion":"LOCAL","texto":"","pagina":0}` |
| `consultar_convocatoria` | `{"codigo_bdns":"945274"}` |
| `evaluar_encaje` | `{"codigo_bdns":"945384","perfil":{"actividad":"Actividades deportivas","proyecto":"Escuela deportiva"}}` |
| `preparar_solicitud` | `{"codigo_bdns":"945404"}` |
| `detectar_novedades` | `{"busqueda":{"territorio":"ES70","texto":"deporte"}}` |

### Filtros y seguimiento

En `buscar_subvenciones` puedes combinar `nominativas` (vacío, `excluir` o `solo`), `procedimiento` (`competitiva` o `directa`), `plazo` (`abierto`, `fin`, `futuro`, `bases`, `7` o `30`), `beneficiario` e `instrumento`. Estos dos últimos usan las etiquetas exactas de la BDNS. Los filtros avanzados se aplican a cada página del registro. Si sale vacía y `hasNext` es verdadero, continúa en la siguiente. El filtro de nominativas depende de su identificación en el título.

Para vigilar una búsqueda, guarda en tu cliente los objetos `busqueda` y `revision` que devuelve `detectar_novedades`. En la siguiente consulta pasa la misma `busqueda` y la revisión como `anterior`. Cada comparación cubre una página y vuelve a comprobar los códigos de la revisión anterior. Informa de incorporaciones a esa página y de cambios en plazos y metadatos de documentos oficiales. No programa alertas ni comprueba cambios silenciosos del contenido de webs externas.

El encaje compara un perfil anónimo con etiquetas oficiales y aporta citas de las bases para resolver cuestiones pendientes. La preparación de la solicitud analiza un PDF oficial adjunto de hasta 4 MB y las primeras 40 páginas. Puedes elegir otro adjunto con `documento`. Los escaneos, los textos ilegibles y las bases externas requieren revisión manual. Cada extracto incluye documento y página.

El ejemplo busca convocatorias locales en Murcia. El territorio vacío consulta todos los ámbitos. El código `ES` selecciona el ámbito nacional. El esquema de la herramienta incluye las comunidades y ciudades autónomas. La paginación comienza en cero. La búsqueda incluye histórico y concesiones nominativas. Verifica beneficiarios y plazos en las bases oficiales antes de solicitar una ayuda.

Los filtros y la consulta de búsqueda se transmiten a la API de Accounting Spain para consultar el registro público. Evita incluir datos privados. La disponibilidad depende de esa API y de la BDNS. La licencia MIT cubre el código del proyecto. La reutilización de los datos se rige por las [condiciones de la BDNS](https://www.infosubvenciones.es/bdnstrans/GE/es/avisolegal).

## Prueba en directo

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
