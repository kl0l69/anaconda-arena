/* ==========================================================
   Anaconda Arena — net.js
   Thin wrapper around PeerJS: host a room, join a room,
   send/receive compact JSON messages, reconnect.
   ========================================================== */
(function () {
  'use strict';

  const PREFIX = 'anaconda-arena-v2-';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function makeCode(len) {
    let out = '';
    for (let i = 0; i < (len || 4); i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    return out;
  }

  function hostId(code) { return PREFIX + code; }

  const Net = {
    makeCode: makeCode,

    /* Host a room. handlers: {open, conn, data(conn,msg), close(conn), error(err)} */
    host: function (code, handlers) {
      const peer = new Peer(hostId(code), { debug: 0 });
      const conns = new Map();
      let destroyed = false;

      peer.on('open', function (id) { handlers.open && handlers.open(id); });
      peer.on('error', function (err) {
        if (destroyed) return;
        handlers.error && handlers.error(err);
      });
      peer.on('disconnected', function () {
        if (!destroyed) { try { peer.reconnect(); } catch (e) {} }
      });
      peer.on('connection', function (conn) {
        conn.on('open', function () {
          conns.set(conn.peer, conn);
          handlers.conn && handlers.conn(conn);
        });
        conn.on('data', function (msg) { handlers.data && handlers.data(conn, msg); });
        conn.on('close', function () {
          conns.delete(conn.peer);
          handlers.close && handlers.close(conn);
        });
        conn.on('error', function () {});
      });

      return {
        peer: peer,
        conns: conns,
        send: function (conn, msg) {
          if (conn && conn.open) { try { conn.send(msg); } catch (e) {} }
        },
        broadcast: function (msg) {
          conns.forEach(function (c) {
            if (c.open) { try { c.send(msg); } catch (e) {} }
          });
        },
        destroy: function () {
          destroyed = true;
          conns.forEach(function (c) { try { c.close(); } catch (e) {} });
          try { peer.destroy(); } catch (e) {}
        }
      };
    },

    /* Join a room. handlers: {open, data(msg), close, error(err)} */
    join: function (code, handlers) {
      // An explicit client id keeps PeerJS from having to ask the broker for
      // one, which is the step that fails behind restrictive networks.
      const clientId = PREFIX + 'c-' + Math.random().toString(36).slice(2, 10);
      const peer = new Peer(clientId, { debug: 0 });
      let conn = null, closed = false, opened = false;

      peer.on('open', function () {
        conn = peer.connect(hostId(code), { reliable: true });
        const timer = setTimeout(function () {
          if (!opened) { handlers.error && handlers.error({ type: 'timeout' }); try { peer.destroy(); } catch (e) {} }
        }, 25000);

        conn.on('open', function () {
          opened = true;
          clearTimeout(timer);
          handlers.open && handlers.open(conn);
        });
        conn.on('data', function (msg) { handlers.data && handlers.data(msg); });
        conn.on('close', function () {
          if (!closed) { closed = true; handlers.close && handlers.close(); }
        });
        conn.on('error', function () {});
      });

      peer.on('error', function (err) {
        if (closed) return;
        handlers.error && handlers.error(err);
      });

      return {
        peer: peer,
        send: function (msg) { if (conn && conn.open) { try { conn.send(msg); } catch (e) {} } },
        destroy: function () {
          closed = true;
          try { conn && conn.close(); } catch (e) {}
          try { peer.destroy(); } catch (e) {}
        }
      };
    },

    available: function () { return typeof Peer !== 'undefined'; }
  };

  window.Net = Net;
})();
