const fs = require('fs');
const path = require('path');

function findSessionDir(baseDir = process.cwd(), depth = 0) {
    if (depth > 3) return null;
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const fullPath = path.join(baseDir, entry.name);
        if (entry.isFile() && entry.name === 'creds.json') return baseDir;
        if (entry.isDirectory()) {
            const found = findSessionDir(fullPath, depth + 1);
            if (found) return found;
        }
    }
    return null;
}

function healAndRestart() {
    const sessionDir = findSessionDir();
    if (!sessionDir) return;
    for (const file of fs.readdirSync(sessionDir)) {
        if (file.startsWith('session-') || file.startsWith('sender-key-')) {
            try { fs.unlinkSync(path.join(sessionDir, file)); } catch {}
        }
    }
    console.log(`[Auto-Heal] Session di ${sessionDir} dibersihkan. Restarting...`);
    setTimeout(() => process.exit(1), 1000);
}

let errCount = 0;
const origError = console.error;
console.error = (...args) => {
    const text = args.map(String).join(' ');
    if (text.includes('Over 2000 messages into the future') || text.includes('Bad MAC')) {
        errCount++;
        if (errCount >= 3) {
            errCount = 0;
            healAndRestart();
        }
    }
    origError.apply(console, args);
};
