/* ローカル起動時は同梱のローカルAPI、それ以外はGAS APIを使う */
window.GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbz7cL536QjRLBjOBV62IkWCYIUe_ai5r6b28yOCXDtzHG9AYOfVP-FD53T8G2G_8D6c/exec';

window.isLocalExperiment = ['localhost', '127.0.0.1'].includes(location.hostname);

window.gasGet = async function(action, parameters = {}) {
    if (window.isLocalExperiment) {
        const query = new URLSearchParams({action, ...parameters});
        const response = await fetch(`/api?${query}`);
        if (!response.ok) throw new Error('ローカル保存データを読み込めませんでした。');
        return response.json();
    }
    return new Promise((resolve, reject) => {
        if (!window.GAS_WEB_APP_URL || window.GAS_WEB_APP_URL.includes('PASTE_')) {
            reject(new Error('GASのウェブアプリURLが未設定です。gas-client.jsを設定してください。'));
            return;
        }
        const callbackName = `gasCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const query = new URLSearchParams({action, ...parameters, callback: callbackName});
        const script = document.createElement('script');
        const timeout = window.setTimeout(() => finish(new Error('GASから応答がありません。')), 20000);
        function finish(error, value) {
            window.clearTimeout(timeout);
            delete window[callbackName];
            script.remove();
            if (error) reject(error);
            else resolve(value);
        }
        window[callbackName] = value => finish(null, value);
        script.onerror = () => finish(new Error('GASへの接続に失敗しました。'));
        script.src = `${window.GAS_WEB_APP_URL}?${query.toString()}`;
        document.head.appendChild(script);
    });
};

// Driveの共有URLはHTMLのダウンロード画面になるため、音声データを取得して再生用URLにする。
window.experimentAudioUrl = async function(fileId, fallbackUrl) {
    if (window.isLocalExperiment || !fileId) return fallbackUrl;
    window._experimentAudioUrls = window._experimentAudioUrls || new Map();
    if (window._experimentAudioUrls.has(fileId)) return window._experimentAudioUrls.get(fileId);
    const result = await window.gasGet('audio', {fileId});
    if (!result.ok || !result.base64) throw new Error(result.error || '音源データを取得できませんでした。');
    const binary = atob(result.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const objectUrl = URL.createObjectURL(new Blob([bytes], {type: result.mimeType || 'audio/wav'}));
    window._experimentAudioUrls.set(fileId, objectUrl);
    return objectUrl;
};

window.gasPostAndWait = async function(payload, receiptToken = payload.token) {
    if (window.isLocalExperiment) {
        const response = await fetch('/api', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || 'ローカル保存に失敗しました。');
        return result.value;
    }
    if (!window.GAS_WEB_APP_URL || window.GAS_WEB_APP_URL.includes('PASTE_')) {
        throw new Error('GASのウェブアプリURLが未設定です。gas-client.jsを設定してください。');
    }
    // CORSの事前確認が起きないtext/plainでPOSTし、JSONPの受領確認で保存完了を確かめる。
    await fetch(window.GAS_WEB_APP_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: {'Content-Type': 'text/plain;charset=UTF-8'},
        body: JSON.stringify(payload)
    });
    for (let attempt = 0; attempt < 30; attempt++) {
        const receipt = await window.gasGet('receipt', {token: receiptToken});
        if (receipt.ready) {
            if (!receipt.ok) throw new Error(receipt.error || 'GASで処理できませんでした。');
            return receipt.value;
        }
        await new Promise(resolve => window.setTimeout(resolve, 700));
    }
    throw new Error('保存の確認に時間がかかっています。接続状態を確認して再試行してください。');
};
