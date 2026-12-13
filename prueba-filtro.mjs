import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificarAcceso } from './filtro.mjs';

const estado = ficha => clasificarAcceso(ficha).estado;

test('marca como candidatas las líneas generales canónicas', () => {
  assert.equal(estado({ descripcion: 'Programa Auto+ de apoyo general a la movilidad' }), 'candidata');
  assert.equal(estado({ tipoConvocatoria: 'Programa de contratación', descripcion: 'Incentivos generales' }), 'candidata');
});

test('no trata la concesión directa como razón suficiente para excluir', () => {
  assert.equal(estado({ tipoConvocatoria: 'Concesión directa', descripcion: 'Ayudas para entidades locales' }), 'revisar');
  assert.equal(estado({ tipoConvocatoria: 'Concesión directa', descripcion: 'Subvención a favor de la Fundación Ejemplo' }), 'excluir');
});

test('separa concesiones nominativas y convocatorias competitivas generales', () => {
  assert.equal(estado({ descripcion: 'Concesión nominativa de subvención para proyecto cultural' }), 'excluir');
  assert.equal(estado({ tipoConvocatoria: 'Concurrencia competitiva', descripcion: 'Ayudas generales a proyectos culturales' }), 'candidata');
});

test('trata convenios e instrumentos ambiguos con cautela', () => {
  assert.equal(estado({ descripcion: 'Convenio de colaboración para financiar servicios públicos' }), 'revisar');
  assert.equal(estado({ descripcion: 'Subvención mediante convenio a la Asociación Ejemplo' }), 'excluir');
  assert.equal(estado({ tipoConvocatoria: 'Instrumental', descripcion: 'Transferencia para actuaciones' }), 'revisar');
});

test('detecta ayudas para una entidad destinataria concreta', () => {
  assert.equal(estado({ descripcion: 'Subvención a favor de la Fundación Ejemplo para un centro' }), 'excluir');
  assert.equal(estado({ beneficiario: 'Entidad Ejemplo', descripcion: 'Ayuda para inversiones' }), 'excluir');
});

test('deriva procedimientos arbitrales y liquidaciones concretas a revisión', () => {
  assert.equal(estado({ descripcion: 'Laudo de procedimiento arbitral laboral relativo a salarios' }), 'excluir');
  assert.equal(estado({ descripcion: 'Liquidación definitiva de las aportaciones concedidas a Entidad Ejemplo SLU' }), 'excluir');
});

test('usa revisar para los casos dudosos y no excluye por el tipo directo', () => {
  assert.equal(estado({ tipoConvocatoria: 'Directa', descripcion: 'Resolución de apoyo sectorial' }), 'revisar');
  assert.equal(estado({ descripcion: 'Mención genérica a programa de ayudas' }), 'revisar');
});
