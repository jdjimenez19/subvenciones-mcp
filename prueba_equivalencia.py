"""Compara las cinco herramientas del MCP público con ambos adaptadores stdio."""

import asyncio
import json
import sys
from contextlib import AsyncExitStack
from datetime import timedelta
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.client.streamable_http import streamable_http_client

URL = "https://www.accountingspain.com/subvenciones/mcp"
RAIZ = Path(__file__).resolve().parent
CASOS = {
    "buscar_subvenciones": {
        "territorio": "ES70",
        "texto": "convocatoria subvenciones entidades deportivas 2026",
    },
    "consultar_convocatoria": {"codigo_bdns": "945404"},
    "evaluar_encaje": {
        "codigo_bdns": "945384",
        "perfil": {"actividad": "Actividades deportivas", "proyecto": "Escuela deportiva"},
    },
    "preparar_solicitud": {"codigo_bdns": "945404"},
}
NOMBRES = {*CASOS, "detectar_novedades"}


async def comprobar():
    async with AsyncExitStack() as stack:
        remoto = await stack.enter_async_context(streamable_http_client(URL))
        python = await stack.enter_async_context(stdio_client(StdioServerParameters(
            command=sys.executable, args=[str(RAIZ / "mcp_subvenciones.py")],
        )))
        node = await stack.enter_async_context(stdio_client(StdioServerParameters(
            command="node", args=[str(RAIZ / "stdio.mjs")],
        )))
        sesiones = {}
        for nombre, (lector, escritor) in (
            ("HTTP", remoto[:2]), ("Python stdio", python), ("Node stdio", node),
        ):
            sesion = await stack.enter_async_context(ClientSession(
                lector, escritor, read_timeout_seconds=timedelta(seconds=90),
            ))
            await sesion.initialize()
            sesiones[nombre] = sesion

        async def listar(nombre, sesion):
            herramientas = (await sesion.list_tools()).tools
            assert {tool.name for tool in herramientas} == NOMBRES, nombre
            assert all(tool.annotations and tool.annotations.readOnlyHint for tool in herramientas), nombre
            return {tool.name: (tool.description, tool.inputSchema, tool.annotations)
                    for tool in herramientas}

        async def llamar(nombre, argumentos):
            async def leer(transporte, sesion):
                respuesta = await sesion.call_tool(nombre, argumentos)
                assert not respuesta.isError, (transporte, nombre, respuesta.content)
                assert len(respuesta.content) == 1, (transporte, nombre)
                return json.loads(respuesta.content[0].text)

            return await asyncio.gather(*(leer(*par) for par in sesiones.items()))

        def comparar(nombre, resultados):
            esperado, *adaptadores = resultados
            for transporte, datos in zip(list(sesiones)[1:], adaptadores, strict=True):
                assert datos == esperado, f"{nombre}: los datos de {transporte} difieren de HTTP"
            return esperado

        comparar("tools/list", await asyncio.gather(*(listar(*par) for par in sesiones.items())))
        for nombre, argumentos in CASOS.items():
            resultados = await llamar(nombre, argumentos)
            if nombre == "buscar_subvenciones":
                filas = comparar(nombre, [[(fila["numeroConvocatoria"], fila["fuente"])
                                             for fila in datos["content"]] for datos in resultados])
                assert filas, "La búsqueda en Canarias no devolvió resultados"
            else:
                datos = comparar(nombre, resultados)
                if nombre == "consultar_convocatoria":
                    assert str(datos["codigoBDNS"]) == argumentos["codigo_bdns"]
                elif nombre == "evaluar_encaje":
                    assert datos["cumple"] and datos["pendiente"]
                elif nombre == "preparar_solicitud":
                    assert datos["evidencias"], datos["avisos"]
                    assert all(cita["pagina"] >= 1 and cita["cita"] and cita["fuente"]
                               for cita in datos["evidencias"])

        def sin_fecha(datos):
            revision = {k: v for k, v in datos["revision"].items() if k != "fecha"}
            assert datos["revision"]["fecha"]
            return {**datos, "revision": revision}

        busqueda = CASOS["buscar_subvenciones"]
        iniciales = await llamar("detectar_novedades", {"busqueda": busqueda})
        inicial = comparar("detectar_novedades (primera revisión)", list(map(sin_fecha, iniciales)))
        assert inicial["primera_revision"] and inicial["revision"]["fichas"]
        nuevas = await llamar("detectar_novedades", {"busqueda": busqueda, "anterior": iniciales[0]["revision"]})
        siguiente = comparar("detectar_novedades (comparación)", list(map(sin_fecha, nuevas)))
        assert not siguiente["primera_revision"]

    print("Cinco herramientas equivalentes en HTTP, Python stdio y Node stdio.")


if __name__ == "__main__":
    asyncio.run(comprobar())
