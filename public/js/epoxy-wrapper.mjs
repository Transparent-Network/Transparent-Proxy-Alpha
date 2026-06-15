import EpoxyTransport from '/epoxy/index.mjs';

export default class SafeEpoxyTransport extends EpoxyTransport {
  async request(remote, method, body, headers, signal) {
    // headers がイテレート不可能なオブジェクトである場合、Map に変換する
    const iterableHeaders = (headers && typeof headers === 'object' && !(Symbol.iterator in headers))
      ? new Map(Object.entries(headers))
      : headers;
    return super.request(remote, method, body, iterableHeaders, signal);
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    // requestHeaders がイテレート不可能なオブジェクトである場合、Map に変換する
    const iterableHeaders = (requestHeaders && typeof requestHeaders === 'object' && !(Symbol.iterator in requestHeaders))
      ? new Map(Object.entries(requestHeaders))
      : requestHeaders;
    return super.connect(url, protocols, iterableHeaders, onopen, onmessage, onclose, onerror);
  }
}
