"""Prueba de integración HTTP de solo lectura."""
import asyncio
import json

from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

URL = "https://www.accountingspain.com/subvenciones/mcp"
EXPECTED = {"buscar_subvenciones", "consultar_convocatoria", "evaluar_encaje",
            "preparar_solicitud", "detectar_novedades", "verificar_plazos", "buscar_oportunidades"}


async def main():
    async with streamable_http_client(URL) as (reader, writer, _):
        async with ClientSession(reader, writer) as session:
            await session.initialize()
            tools = (await session.list_tools()).tools
            assert {tool.name for tool in tools} == EXPECTED
            assert all(tool.annotations and tool.annotations.readOnlyHint
                       for tool in tools)
            response = await session.call_tool("buscar_subvenciones",
                                               {"territorio": "ES70", "pagina": 0})
            assert not response.isError, response.content
            data = json.loads(response.content[0].text)
            assert isinstance(data["content"], list)
            print("HTTP correcto: siete herramientas; búsqueda Canarias válida.")


if __name__ == "__main__":
    asyncio.run(main())
