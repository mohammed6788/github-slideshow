import { IDBFactory } from 'fake-indexeddb';
globalThis.__MIYAR_IDB__ = new IDBFactory(); // قاعدة في الذاكرة للعرض التجريبي فقط، دون المساس بـ window.indexedDB
import './demo-boot.js';
import './app.js';
