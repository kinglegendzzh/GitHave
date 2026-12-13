import dgram from 'node:dgram'
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import tls from 'node:tls'

const INSTALL_MARKER = Symbol.for('githave.paperclip.buildNetworkDenied')

function denyBuildNetwork() {
  const error = new Error('Paperclip offline build network access is denied')
  error.code = 'PAPERCLIP_BUILD_NETWORK_DENIED'
  throw error
}

function replace(target, key, value = denyBuildNetwork) {
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: Object.prototype.propertyIsEnumerable.call(target, key),
    value,
    writable: true
  })
}

if (globalThis[INSTALL_MARKER] !== true) {
  Object.defineProperty(globalThis, INSTALL_MARKER, {
    configurable: false,
    enumerable: false,
    value: true,
    writable: false
  })
  replace(globalThis, 'fetch', async () => denyBuildNetwork())
  if (typeof globalThis.WebSocket === 'function') {
    replace(globalThis, 'WebSocket', denyBuildNetwork)
  }

  for (const client of [http, https]) {
    replace(client, 'get')
    replace(client, 'request')
  }
  replace(net, 'connect')
  replace(net, 'createConnection')
  replace(net.Socket.prototype, 'connect')
  replace(tls, 'connect')
  replace(tls.TLSSocket.prototype, 'connect')
  replace(dgram, 'createSocket')

  for (const key of [
    'lookup',
    'lookupService',
    'resolve',
    'resolve4',
    'resolve6',
    'resolveAny',
    'resolveCaa',
    'resolveCname',
    'resolveMx',
    'resolveNaptr',
    'resolveNs',
    'resolvePtr',
    'resolveSoa',
    'resolveSrv',
    'resolveTxt',
    'reverse'
  ]) {
    replace(dns, key)
    replace(dns.promises, key, async () => denyBuildNetwork())
  }
  replace(dns, 'Resolver')
  replace(dns.promises, 'Resolver')
  syncBuiltinESMExports()
}
