"""Comprueba el registro de herramientas y una búsqueda seguida de la ficha oficial."""
import asyncio
import json
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def comprobar():
    script = Path(__file__).with_name("mcp_subvenciones.py")
    params = StdioServerParameters(command=sys.executable, args=[str(script)])
    async with stdio_client(params) as (reader, writer), ClientSession(reader, writer) as session:
        await session.initialize()
        nombres = {tool.name for tool in (await session.list_tools()).tools}
        assert nombres == {"buscar_subvenciones", "consultar_convocatoria", "evaluar_encaje", "preparar_solicitud", "detectar_novedades", "verificar_plazos", "buscar_oportunidades"}
        resultado = await session.call_tool("buscar_subvenciones", {"territorio": "ES62", "administracion": "LOCAL"})
        assert not resultado.isError, resultado.content
        filas = json.loads(resultado.content[0].text)["content"]
        assert filas and all(fila["nivel1"] == "LOCAL" for fila in filas)
        codigo = str(filas[0]["numeroConvocatoria"])
        ficha = await session.call_tool("consultar_convocatoria", {"codigo_bdns": codigo})
        assert not ficha.isError, ficha.content
        assert str(json.loads(ficha.content[0].text)["codigoBDNS"]) == codigo
        async def llamar(nombre, args):
            respuesta = await session.call_tool(nombre, args)
            assert not respuesta.isError, respuesta.content
            return json.loads(respuesta.content[0].text)

        filtrada = await llamar("buscar_subvenciones", {"territorio":"ES70","nominativas":"solo"})
        assert filtrada["totalElements"] is None and "hasNext" in filtrada
        solicitud = await llamar("preparar_solicitud", {"codigo_bdns":"945404"})
        assert solicitud["evidencias"], solicitud["avisos"]
        encaje = await llamar("evaluar_encaje", {"codigo_bdns":"945384","perfil":{"actividad":"Actividades deportivas","proyecto":"Escuela deportiva"}})
        assert encaje["cumple"] and encaje["pendiente"]
        busqueda = {"texto":"convocatoria subvenciones entidades deportivas 2026","territorio":"ES70"}
        primera = await llamar("detectar_novedades", {"busqueda":busqueda})
        assert primera["primera_revision"] and primera["revision"]["fichas"]
        segunda = await llamar("detectar_novedades", {"busqueda":busqueda,"anterior":primera["revision"]})
        assert not segunda["primera_revision"]
        print("Siete herramientas verificadas; ficha", codigo, "y", len(solicitud["evidencias"]), "citas del PDF.")



if __name__ == "__main__":
    asyncio.run(comprobar())
