// ==UserScript==
// @name         Tencent WeTV
// @description  Watch videos in external player.
// @version      1.1.0
// @include      /^https?:\/\/(?:www\.)?wetv\.vip\/(?:[^?#]+\/)?play/.+$/
// @icon         https://vfiles.wetvinfo.com/vupload/20200713/favicon.ico
// @run-at       document-end
// @grant        unsafeWindow
// @grant        GM_getUserAgent
// @grant        GM_startIntent
// @homepage     https://github.com/warren-bank/crx-Tencent-WeTV/tree/webmonkey-userscript/es6
// @supportURL   https://github.com/warren-bank/crx-Tencent-WeTV/issues
// @downloadURL  https://github.com/warren-bank/crx-Tencent-WeTV/raw/webmonkey-userscript/es6/webmonkey-userscript/Tencent-WeTV.user.js
// @updateURL    https://github.com/warren-bank/crx-Tencent-WeTV/raw/webmonkey-userscript/es6/webmonkey-userscript/Tencent-WeTV.user.js
// @namespace    warren-bank
// @author       Warren Bank
// @copyright    Warren Bank
// ==/UserScript==

// ----------------------------------------------------------------------------- constants

var constants = {
  "user_options": {
    "VIP": {
      "HIDE":      0,
      "SHOW_INFO": 1,
      "SHOW":      2
    }
  }
}

var user_options = {
  "common": {
    "VIP":              constants.user_options.VIP.HIDE,
    "caption_language": "EN",       // language code (null = no captions, "AR" = Arabic, "EN" = English, "ES" = Spanish, "ID" = Indonesian, "JA" = Japanese, "KO" = Korean, "MS" = Malay, "PT" = Portuguese, "TH" = Thai, "VI" = Vietnamese)
    "corsproxy":        true
  },
  "developer": {
    "debug": false
  },
  "webmonkey": {
    "post_intent_redirect_to_url":  null
  },
  "greasemonkey": {
    "redirect_to_webcast_reloaded": true,
    "force_http":                   true,
    "force_https":                  false
  }
}

if (user_options.common.caption_language)
  user_options.common.caption_language = user_options.common.caption_language.toUpperCase()

var state = {
  page_url:    null,
  user_agent:  null,
  series_info: null,
  video_info:  null,
  all_videos:  null
}

// ----------------------------------------------------------------------------- helpers (text)

var trim_left = function(haystack, needle) {
  var chunk = haystack.substring(0, needle.length)
  return (chunk === needle)
    ? haystack.substring(needle.length, haystack.length)
    : haystack
}

var trim_right = function(haystack, needle) {
  var chunk = haystack.substring((haystack.length - needle.length), haystack.length)
  return (chunk === needle)
    ? haystack.substring(0, (haystack.length - needle.length))
    : haystack
}

// ----------------------------------------------------------------------------- helpers (xhr)

var serialize_xhr_body_object = function(data) {
  if (typeof data === 'string')
    return data

  if (!(data instanceof Object))
    return null

  var body = []
  var keys = Object.keys(data)
  var key, val
  for (var i=0; i < keys.length; i++) {
    key = keys[i]
    val = data[key]
    val = encodeURIComponent(val)

    body.push(key + '=' + val)
  }
  body = body.join('&')
  return body
}

var download_text = function(url, headers, data, callback) {
  if (data) {
    if (!headers)
      headers = {}
    if (!headers['content-type'])
      headers['content-type'] = 'application/x-www-form-urlencoded'

    switch(headers['content-type'].toLowerCase()) {
      case 'application/json':
        data = JSON.stringify(data)
        break

      case 'application/x-www-form-urlencoded':
      default:
        data = serialize_xhr_body_object(data)
        break
    }
  }

  var xhr    = new unsafeWindow.XMLHttpRequest()
  var method = data ? 'POST' : 'GET'

  xhr.open(method, url, true, null, null)

  if (headers && (typeof headers === 'object')) {
    var keys = Object.keys(headers)
    var key, val
    for (var i=0; i < keys.length; i++) {
      key = keys[i]
      val = headers[key]
      xhr.setRequestHeader(key, val)
    }
  }

  xhr.onload = function(e) {
    if (xhr.readyState === 4) {
      if (xhr.status === 200) {
        callback(null, xhr.responseText)
      }
    }
  }

  xhr.onerror = function(error) {
    callback(error)
  }

  if (data)
    xhr.send(data)
  else
    xhr.send()
}

var download_json = function(url, headers, data, callback) {
  if (!headers)
    headers = {}
  if (!headers.accept)
    headers.accept = 'application/json'

  download_text(url, headers, data, function(error, text){
    if (error) {
      callback(error)
    }
    else {
      try {
        callback(null, JSON.parse(text))
      }
      catch(e) {
        callback(e)
      }
    }
  })
}

// ----------------------------------------------------------------------------- API (helper)

var corsproxy = function(url) {
  if (!user_options.common.corsproxy) return url

  // https://github.com/warren-bank/cloudflare-workers/tree/corsproxy
  // https://github.com/warren-bank/single-page-apps/blob/gh-pages/yt-dlp-web-console/index.pyodide-0.27.0-fork-2.0.0.html#L620
  // https://github.com/warren-bank/single-page-apps/blob/gh-pages/yt-dlp-web-console/index.pyodide-0.27.0-fork-2.0.0.html#L764

  url = 'https://cors-yt-dlp-web-console.warren-bank.workers.dev/?key=warren-bank&url=' + encodeURIComponent(url)
  return url
}

// ----------------------------------------------------------------------------- API (low level)
// based on: https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.06.09/yt_dlp/extractor/tencent.py

function _get_video_api_response(video_url, video_id, series_id, subtitle_format, video_format, video_quality, callback) {
    const _API_URL = 'https://play.wetv.vip/getvinfo'
    const _HOST = 'wetv.vip'
    const _REFERER = 'wetv.vip'
    const _APP_VERSION = '3.5.57'
    const _PLATFORM = '4830201'

    const chars = '0123456789abcdefghijklmnopqrstuvwxyz';
    function randomChoices(chars, k) {
        let result = '';
        for (let i = 0; i < k; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
    }

    const guid = randomChoices(chars, 16);

    _get_ckey(video_id, video_url, guid, _APP_VERSION, _PLATFORM)
    .then(function(ckey) {
      const query = {
          vid: video_id,
          cid: series_id,
          cKey: ckey,
          encryptVer: '8.1',
          spcaptiontype: subtitle_format === 'vtt' ? '1' : '0',
          sphls: video_format === 'hls' ? '2' : '0',
          dtype: video_format === 'hls' ? '3' : '0',
          defn: video_quality,
          spsrt: '2',  // Enable subtitles
          sphttps: '1',  // Enable HTTPS
          otype: 'json',
          spwm: '1',
          hevclv: '28',  // Enable HEVC
          drm: '40',  // Enable DRM
          spvideo: '4',  // For HDR
          spsfrhdr: '100',
          host: _HOST,
          referer: _REFERER,
          ehost: video_url,
          appVer: _APP_VERSION,
          platform: _PLATFORM,
          guid: guid,
          flowid: randomChoices(chars, 32),
      };

      const api_url = corsproxy(
        _API_URL + '?' + serialize_xhr_body_object(query)
      )

      download_text(api_url, null, null, function(error, text) {
        if (error || !text) return

        text = trim_left( text, 'QZOutputJson=')
        text = trim_right(text, ';')

        let vinfo
        try {
          vinfo = JSON.parse(text)
        }
        catch(e) {}
        if (!vinfo) return

        if (user_options.developer.debug)
          console.log(vinfo)

        let captions = []
        let videos   = []

        try {
          captions = vinfo.sfl.fi
            .map(caption => {
              return {
                lang: caption.lang,
                name: caption.name,
                url:  caption.url.replace(/\.m3u8.*$/, '')
              }
            })
        }
        catch(e1) {}

        try {
          for (var vi of vinfo.vl.vi) {
            for (var video of vi.ul.ui) {
              videos.push(
                video.url + video.hls.pt
              )
            }
          }
        }
        catch(e2) {}

        callback({captions, videos})
      })
    })
}

// returns a Promise
function _get_ckey(video_id, url, guid, _APP_VERSION, _PLATFORM) {
    const ua = state.user_agent;

    const payload = `${video_id}|${Math.floor(Date.now() / 1000)}|mg3c3b04ba|${_APP_VERSION}|${guid}|${_PLATFORM}|${url.slice(0, 48)}|${ua.toLowerCase().slice(0, 48)}||Mozilla|Netscape|Windows x86_64|00|`;

    const sumCharCodes = (str) => {
        let sum = 0;
        for (let i = 0; i < str.length; i++) {
            sum += str.charCodeAt(i);
        }
        return sum;
    };

    const fullPayload = `|${sumCharCodes(payload)}|${payload}`;

    // AES CBC encryption with whitespace padding
    // Using Web Crypto API for AES-CBC encryption
    // Note: Web Crypto API works with ArrayBuffers and Promises

    const keyBytes = Uint8Array.from([0x4f, 0x6b, 0xda, 0xa3, 0x9e, 0x2f, 0x8c, 0xb0, 0x7f, 0x5e, 0x72, 0x2d, 0x9e, 0xde, 0xf3, 0x14]);
    const ivBytes = Uint8Array.from([0x01, 0x50, 0x4a, 0xf3, 0x56, 0xe6, 0x19, 0xcf, 0x2e, 0x42, 0xbb, 0xa6, 0x8c, 0x3f, 0x70, 0xf9]);

    // Whitespace padding function
    function whitespacePad(data) {
        const blockSize = 16;
        const padLength = blockSize - (data.length % blockSize);
        const padChar = 0x20; // space character
        const padded = new Uint8Array(data.length + padLength);
        padded.set(data);
        for (let i = data.length; i < padded.length; i++) {
            padded[i] = padChar;
        }
        return padded;
    }

    async function aesCbcEncryptBytes(plaintextBytes, keyBytes, ivBytes) {
        const paddedPlaintext = whitespacePad(plaintextBytes);
        const cryptoKey = await crypto.subtle.importKey(
            'raw',
            keyBytes,
            { name: 'AES-CBC' },
            false,
            ['encrypt']
        );
        const encrypted = await crypto.subtle.encrypt(
            { name: 'AES-CBC', iv: ivBytes },
            cryptoKey,
            paddedPlaintext
        );
        return new Uint8Array(encrypted);
    }

    const encoder = new TextEncoder();
    const plaintextBytes = encoder.encode(fullPayload);

    return aesCbcEncryptBytes(plaintextBytes, keyBytes, ivBytes).then(encryptedBytes => {
        // Convert to hex uppercase
        return Array.from(encryptedBytes).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    });
}

// ----------------------------------------------------------------------------- API (high level)

var download_hls_url = function(video_id, callback) {
  var video_url       = state.page_url
  var series_id       = state.series_info.series_id
  var subtitle_format = 'srt'
  var video_format    = 'hls'
  var video_quality   = 'hd'

  _get_video_api_response(video_url, video_id, series_id, subtitle_format, video_format, video_quality, function(video_api_response) {
    var video_url, caption_url

    if (!video_api_response || !Array.isArray(video_api_response.videos) || !video_api_response.videos.length) return

    video_url = video_api_response.videos[0]

    if (user_options.common.caption_language && Array.isArray(video_api_response.captions)) {
      var caption
      for (var i=0; i < video_api_response.captions.length; i++) {
        caption = video_api_response.captions[i]
        if (caption.lang === user_options.common.caption_language) {
          caption_url = caption.url
          break
        }
      }
    }

    callback(video_url, caption_url)
  })
}

var download_video_url = function(video_id, callback) {
  download_hls_url(video_id, function(video_url, caption_url) {
    callback(video_url, /* video_type= */ 'application/x-mpegurl', caption_url)
  })
}

var process_video = function(video_id) {
  download_hls_url(video_id, process_hls_url)
}

// ----------------------------------------------------------------------------- URL links to tools on Webcast Reloaded website

var get_webcast_reloaded_url = function(video_url, caption_url, referer_url, force_http, force_https) {
  force_http  = (typeof force_http  === 'boolean') ? force_http  : user_options.greasemonkey.force_http
  force_https = (typeof force_https === 'boolean') ? force_https : user_options.greasemonkey.force_https

  var encoded_video_url, encoded_caption_url, encoded_referer_url, webcast_reloaded_base, webcast_reloaded_url

  encoded_video_url     = encodeURIComponent(encodeURIComponent(btoa(video_url)))
  encoded_caption_url   = caption_url ? encodeURIComponent(encodeURIComponent(btoa(caption_url))) : null
  referer_url           = referer_url ? referer_url : unsafeWindow.location.href
  encoded_referer_url   = encodeURIComponent(encodeURIComponent(btoa(referer_url)))

  webcast_reloaded_base = {
    "https": "https://warren-bank.github.io/crx-webcast-reloaded/external_website/index.html",
    "http":  "http://webcast-reloaded.frii.site/index.html"
  }

  webcast_reloaded_base = (force_http)
                            ? webcast_reloaded_base.http
                            : (force_https)
                               ? webcast_reloaded_base.https
                               : (video_url.toLowerCase().indexOf('http:') === 0)
                                  ? webcast_reloaded_base.http
                                  : webcast_reloaded_base.https

  webcast_reloaded_url  = webcast_reloaded_base + '#/watch/' + encoded_video_url + (encoded_caption_url ? ('/subtitle/' + encoded_caption_url) : '') + '/referer/' + encoded_referer_url
  return webcast_reloaded_url
}

// ----------------------------------------------------------------------------- URL redirect

var determine_video_type = function(video_url) {
  if (!video_url) return null

  var video_url_regex_pattern = /^.*\.(mp4|mp4v|mpv|m1v|m4v|mpg|mpg2|mpeg|xvid|webm|3gp|avi|mov|mkv|ogv|ogm|m3u8|mpd|ism(?:[vc]|\/manifest)?)(?:[\?#].*)?$/i
  var matches, file_ext, video_type

  matches = video_url_regex_pattern.exec(video_url)

  if (matches && matches.length)
    file_ext = matches[1]

  if (file_ext) {
    switch (file_ext) {
      case "mp4":
      case "mp4v":
      case "m4v":
        video_type = "video/mp4"
        break
      case "mpv":
        video_type = "video/MPV"
        break
      case "m1v":
      case "mpg":
      case "mpg2":
      case "mpeg":
        video_type = "video/mpeg"
        break
      case "xvid":
        video_type = "video/x-xvid"
        break
      case "webm":
        video_type = "video/webm"
        break
      case "3gp":
        video_type = "video/3gpp"
        break
      case "avi":
        video_type = "video/x-msvideo"
        break
      case "mov":
        video_type = "video/quicktime"
        break
      case "mkv":
        video_type = "video/x-mkv"
        break
      case "ogg":
      case "ogv":
      case "ogm":
        video_type = "video/ogg"
        break
      case "m3u8":
        video_type = "application/x-mpegURL"
        break
      case "mpd":
        video_type = "application/dash+xml"
        break
      case "ism":
      case "ism/manifest":
      case "ismv":
      case "ismc":
        video_type = "application/vnd.ms-sstr+xml"
        break
    }
  }

  return video_type ? video_type.toLowerCase() : ""
}

var redirect_to_url = function(url) {
  if (!url) return

  try {
    unsafeWindow.top.location = url
  }
  catch(e) {
    unsafeWindow.window.location = url
  }
}

var process_webmonkey_post_intent_redirect_to_url = function() {
  var url = null

  if (typeof user_options.webmonkey.post_intent_redirect_to_url === 'string')
    url = user_options.webmonkey.post_intent_redirect_to_url

  if (typeof user_options.webmonkey.post_intent_redirect_to_url === 'function')
    url = user_options.webmonkey.post_intent_redirect_to_url()

  if (typeof url === 'string')
    redirect_to_url(url)
}

var process_video_data = function(data) {
  if (!data.video_url) return

  if (!data.referer_url)
    data.referer_url = unsafeWindow.location.href

  if (typeof GM_startIntent === 'function') {
    // running in Android-WebMonkey: open Intent chooser

    if (!data.video_type)
      data.video_type = determine_video_type(data.video_url)

    var args = [
      /* action = */ 'android.intent.action.VIEW',
      /* data   = */ data.video_url,
      /* type   = */ data.video_type
    ]

    // extras:
    if (data.caption_url) {
      args.push('textUrl')
      args.push(data.caption_url)
    }
    if (data.referer_url) {
      args.push('referUrl')
      args.push(data.referer_url)
    }
    if (data.drm.scheme) {
      args.push('drmScheme')
      args.push(data.drm.scheme)
    }
    if (data.drm.server) {
      args.push('drmUrl')
      args.push(data.drm.server)
    }
    if (data.drm.headers && (typeof data.drm.headers === 'object')) {
      var drm_header_keys, drm_header_key, drm_header_val

      drm_header_keys = Object.keys(data.drm.headers)
      for (var i=0; i < drm_header_keys.length; i++) {
        drm_header_key = drm_header_keys[i]
        drm_header_val = data.drm.headers[drm_header_key]

        args.push('drmHeader')
        args.push(drm_header_key + ': ' + drm_header_val)
      }
    }

    GM_startIntent.apply(this, args)
    process_webmonkey_post_intent_redirect_to_url()
    return true
  }
  else if (user_options.greasemonkey.redirect_to_webcast_reloaded) {
    // running in standard web browser: redirect URL to top-level tool on Webcast Reloaded website

    redirect_to_url(get_webcast_reloaded_url(data.video_url, data.caption_url, data.referer_url))
    return true
  }
  else {
    return false
  }
}

// -------------------------------------

var process_hls_data = function(data) {
  data.video_type = 'application/x-mpegurl'
  process_video_data(data)
}

var process_dash_data = function(data) {
  data.video_type = 'application/dash+xml'
  process_video_data(data)
}

// -------------------------------------

var process_video_url = function(video_url, video_type, caption_url, referer_url) {
  var data = {
    drm: {
      scheme:    null,
      server:    null,
      headers:   null
    },
    video_url:   video_url   || null,
    video_type:  video_type  || null,
    caption_url: caption_url || null,
    referer_url: referer_url || null
  }

  process_video_data(data)
}

var process_hls_url = function(video_url, caption_url, referer_url) {
  process_video_url(video_url, /* video_type= */ 'application/x-mpegurl', caption_url, referer_url)
}

var process_dash_url = function(video_url, caption_url, referer_url) {
  process_video_url(video_url, /* video_type= */ 'application/dash+xml', caption_url, referer_url)
}

// ----------------------------------------------------------------------------- process page

// ------------------------------------- helper:

var inspect_dom = function() {
  var NEXT_DATA, data, series_info, video_info, all_videos

  try {
    NEXT_DATA = JSON.parse(
      unsafeWindow.document.querySelector('script#__NEXT_DATA__[type="application/json"]').textContent
    )

    data = JSON.parse(
      NEXT_DATA.props.pageProps.data
    )

    series_info = {
      series_id:   data.coverInfo.cid,
      year:        data.coverInfo.year,
      title:       data.coverInfo.title,
      description: data.coverInfo.description
    }

    video_info = {
      video_id: data.videoInfo ? data.videoInfo.vid : null
    }

    all_videos = data.videoList
      .filter(function(obj) {
        return !obj.isTrailer && (obj.isFree || user_options.common.VIP)
      })
      .map(function(obj) {
        return {
          video_id:    obj.vid,
          title:       obj.title,
          description: obj.desc,
          duration:    obj.duration,
          is_VIP:      !obj.isFree
        }
      })
  }
  catch(e) {
    series_info = video_info = all_videos = null
  }
  return {series_info, video_info, all_videos}
}

// ----------------------------------------------------------------------------- rewrite DOM to display all available full-episodes for show

// ------------------------------------- constants

var DOM = {
  "strings": {
    "button_download_video":          "Get Video URL",
    "button_start_video":             "Start Video",
    "button_unavailable_video":       "Video Is Not Available",
    "episode_labels": {
      "title":                        "title:",
      "time_duration":                "length:",
      "summary":                      "summary:"
    },
    "episode_units": {
      "duration_hour":                "hour",
      "duration_hours":               "hours",
      "duration_minutes":             "minutes"
    }
  },
  "constants": {
    "dom_classes": {
      "div_episodes":                 "episodes",
      "div_webcast_icons":            "icons-container"
    },
    "img_urls": {
      "base_webcast_reloaded_icons":  "https://github.com/warren-bank/crx-webcast-reloaded/raw/gh-pages/chrome_extension/2-release/popup/img/"
    }
  }
}

// -------------------------------------  URL links to tools on Webcast Reloaded website

var get_webcast_reloaded_url_chromecast_sender = function(video_url, caption_url, referer_url) {
  return get_webcast_reloaded_url(video_url, caption_url, referer_url, /* force_http= */ null, /* force_https= */ null).replace('/index.html', '/chromecast_sender.html')
}

var get_webcast_reloaded_url_airplay_sender = function(video_url, caption_url, referer_url) {
  return get_webcast_reloaded_url(video_url, caption_url, referer_url, /* force_http= */ true, /* force_https= */ false).replace('/index.html', '/airplay_sender.es5.html')
}

var get_webcast_reloaded_url_proxy = function(hls_url, caption_url, referer_url) {
  return get_webcast_reloaded_url(hls_url, caption_url, referer_url, /* force_http= */ true, /* force_https= */ false).replace('/index.html', '/proxy.html')
}

// -------------------------------------  DOM: static skeleton

var reinitialize_dom = function() {
  unsafeWindow.document.close()
  unsafeWindow.document.write('')
  unsafeWindow.document.close()

  var head = unsafeWindow.document.getElementsByTagName('head')[0]
  var body = unsafeWindow.document.body

  var html = {
    "head": [
      '<style>',

      // --------------------------------------------------- CSS: global

      'body {',
      '  background-color: #fff !important;',
      '  text-align: left;',
      '}',

      'body > * {',
      '  display: none !important;',
      '}',

      'body > div.' + DOM.constants.dom_classes.div_episodes + ' {',
      '  display: block !important;',
      '}',

      // --------------------------------------------------- series title

      'div.' + DOM.constants.dom_classes.div_episodes + ' > h2 {',
      '  display: block;',
      '  margin: 0;',
      '  padding: 0.5em;',
      '  font-size: 22px;',
      '  text-align: center;',
      '  background-color: #ccc;',
      '  color: #000;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > h2 + ul > li:first-child {',
      '  margin-top: 0;',
      '  border-top-style: none;',
      '  padding-top: 0;',
      '}',

      // --------------------------------------------------- series description

      'div.' + DOM.constants.dom_classes.div_episodes + ' > blockquote {',
      '  display: block;',
      '  background-color: #eee;',
      '  padding: 0.5em 1em;',
      '  margin: 0;',
      '}',

      // --------------------------------------------------- CSS: episodes

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul {',
      '  list-style: none;',
      '  margin: 0;',
      '  padding: 0;',
      '  padding-left: 1em;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li {',
      '  list-style: none;',
      '  margin-top: 0.5em;',
      '  border-top: 1px solid #999;',
      '  padding-top: 0.5em;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > table {',
      '  min-height: 70px;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > table td:first-child {',
      '  font-style: italic;',
      '  padding-right: 1em;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > table td > a {',
      '  display: inline-block;',
      '  margin: 0;',
      '  color: blue;',
      '  text-decoration: none;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > blockquote {',
      '  display: block;',
      '  background-color: #eee;',
      '  padding: 0.5em 1em;',
      '  margin: 0;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > button {',
      '  margin: 0.75em 0;',
      '}',

      'div.' + DOM.constants.dom_classes.div_episodes + ' > ul > li > div.' + DOM.constants.dom_classes.div_webcast_icons + ' {',
      '}',

      // --------------------------------------------------- CSS: EPG data (links to tools on Webcast Reloaded website)

      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' {',
      '  display: block;',
      '  position: relative;',
      '  z-index: 1;',
      '  float: right;',
      '  margin: 0.5em;',
      '  width: 60px;',
      '  height: 60px;',
      '  max-height: 60px;',
      '  vertical-align: top;',
      '  background-color: #d7ecf5;',
      '  border: 1px solid #000;',
      '  border-radius: 14px;',
      '}',

      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.chromecast,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.chromecast > img,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay > img,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.proxy,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.proxy > img,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.video-link,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.video-link > img {',
      '  display: block;',
      '  width: 25px;',
      '  height: 25px;',
      '}',

      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.chromecast,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.proxy,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.video-link {',
      '  position: absolute;',
      '  z-index: 1;',
      '  text-decoration: none;',
      '}',

      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.chromecast,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay {',
      '  top: 0;',
      '}',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.proxy,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.video-link {',
      '  bottom: 0;',
      '}',

      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.chromecast,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.proxy {',
      '  left: 0;',
      '}',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay,',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.video-link {',
      '  right: 0;',
      '}',
      'div.' + DOM.constants.dom_classes.div_webcast_icons + ' > a.airplay + a.video-link {',
      '  right: 17px; /* (60 - 25)/2 to center when there is no proxy icon */',
      '}',

      '</style>'
    ],
    "body": [
      '<div class="' + DOM.constants.dom_classes.div_episodes + '"></div>'
    ]
  }

  head.innerHTML = '' + html.head.join("\n")
  body.innerHTML = '' + html.body.join("\n")
}

// ------------------------------------- DOM: dynamic elements - common

var make_element = function(elementName, html) {
  var el = unsafeWindow.document.createElement(elementName)

  if (html)
    el.innerHTML = html

  return el
}

// ------------------------------------- DOM: dynamic elements - episodes

var make_webcast_reloaded_div = function(video_url, caption_url, referer_url) {
  var webcast_reloaded_urls = {
//  "index":             get_webcast_reloaded_url(                  video_url, caption_url, referer_url),
    "chromecast_sender": get_webcast_reloaded_url_chromecast_sender(video_url, caption_url, referer_url),
    "airplay_sender":    get_webcast_reloaded_url_airplay_sender(   video_url, caption_url, referer_url),
    "proxy":             get_webcast_reloaded_url_proxy(            video_url, caption_url, referer_url)
  }

  var div = make_element('div')

  var html = [
    '<a target="_blank" class="chromecast" href="' + webcast_reloaded_urls.chromecast_sender + '" title="Chromecast Sender"><img src="'       + DOM.constants.img_urls.base_webcast_reloaded_icons + 'chromecast.png"></a>',
    '<a target="_blank" class="airplay" href="'    + webcast_reloaded_urls.airplay_sender    + '" title="ExoAirPlayer Sender"><img src="'     + DOM.constants.img_urls.base_webcast_reloaded_icons + 'airplay.png"></a>',
    '<a target="_blank" class="proxy" href="'      + webcast_reloaded_urls.proxy             + '" title="HLS-Proxy Configuration"><img src="' + DOM.constants.img_urls.base_webcast_reloaded_icons + 'proxy.png"></a>',
    '<a target="_blank" class="video-link" href="' + video_url                                 + '" title="direct link to video"><img src="'    + DOM.constants.img_urls.base_webcast_reloaded_icons + 'video_link.png"></a>'
  ]

  div.setAttribute('class', DOM.constants.dom_classes.div_webcast_icons)
  div.innerHTML = html.join("\n")

  return div
}

var insert_webcast_reloaded_div = function(block_element, video_url, caption_url, referer_url) {
  var webcast_reloaded_div = make_webcast_reloaded_div(video_url, caption_url, referer_url)

  if (block_element.childNodes.length)
    block_element.insertBefore(webcast_reloaded_div, block_element.childNodes[0])
  else
    block_element.appendChild(webcast_reloaded_div)
}

var download_video = function(video_id, block_element, old_button) {
  var callback = function(video_url, video_type, caption_url) {
    if (video_url) {
      insert_webcast_reloaded_div(block_element, video_url, caption_url)
      add_start_video_button(video_url, video_type, caption_url, block_element, old_button)
    }
    else {
      old_button.innerHTML = DOM.strings.button_unavailable_video
      old_button.disabled  = true
    }
  }

  download_video_url(video_id, callback)
}

// -------------------------------------

var onclick_start_video_button = function(event) {
  event.stopPropagation();event.stopImmediatePropagation();event.preventDefault();event.returnValue=true;

  var button      = event.target
  var video_url   = button.getAttribute('x-video-url')
  var video_type  = button.getAttribute('x-video-type')
  var caption_url = button.getAttribute('x-caption-url')

  if (video_url)
    process_video_url(video_url, video_type, caption_url)
}

var make_start_video_button = function(video_url, video_type, caption_url) {
  var button = make_element('button')

  button.setAttribute('x-video-url',   video_url   || '')
  button.setAttribute('x-video-type',  video_type  || '')
  button.setAttribute('x-caption-url', caption_url || '')
  button.innerHTML = DOM.strings.button_start_video
  button.addEventListener("click", onclick_start_video_button)

  return button
}

var add_start_video_button = function(video_url, video_type, caption_url, block_element, old_button) {
  var new_button = make_start_video_button(video_url, video_type, caption_url)

  if (old_button)
    old_button.parentNode.replaceChild(new_button, old_button)
  else
    block_element.appendChild(new_button)
}

// -------------------------------------

var convert_ms_to_mins = function(X) {
  // (X ms)(1 sec / 1000 ms)(1 min / 60 sec)
  return Math.ceil(X / 60000)
}

var get_ms_duration_time_string = function(ms) {
  var time_string = ''
  var mins = convert_ms_to_mins(ms)
  var hours

  if (mins >= 60) {
    hours       = Math.floor(mins / 60)
    time_string = hours + ' ' + ((hours < 2) ? DOM.strings.episode_units.duration_hour : DOM.strings.episode_units.duration_hours) + ', '
    mins        = mins % 60
  }

  return time_string + mins + ' ' + DOM.strings.episode_units.duration_minutes
}

var make_episode_listitem_html = function(video) {
  if (video.duration)
    video.duration = get_ms_duration_time_string(video.duration * 1000)

  var tr = []

  var append_tr = function(td, colspan) {
    if (Array.isArray(td))
      tr.push('<tr><td>' + td.join('</td><td>') + '</td></tr>')
    else if ((typeof colspan === 'number') && (colspan > 1))
      tr.push('<tr><td colspan="' + colspan + '">' + td + '</td></tr>')
    else
      tr.push('<tr><td>' + td + '</td></tr>')
  }

  if (video.video_id && !video.url)
    video.url   = '/play/' + state.series_info.series_id + '/' + video.video_id
  if (video.title && video.url)
    video.title = '<a target="_blank" href="' + video.url + '">' + video.title + '</a>'
  if (video.title)
    append_tr([DOM.strings.episode_labels.title, video.title])
  if (video.duration)
    append_tr([DOM.strings.episode_labels.time_duration, video.duration])
  if (video.description)
    append_tr(DOM.strings.episode_labels.summary, 2)

  var html = ['<table>' + tr.join("\n") + '</table>']
  if (video.description)
    html.push('<blockquote>' + video.description + '</blockquote>')

  var info = (video.is_VIP && (user_options.common.VIP === constants.user_options.VIP.SHOW_INFO))
    ? ' class="info"'
    : ''

  return '<li x-episode-id="' + video.video_id + '"' + info + '>' + html.join("\n") + '</li>'
}

// -------------------------------------

var onclick_download_show_video_button = function(event) {
  event.stopPropagation();event.stopImmediatePropagation();event.preventDefault();event.returnValue=true;

  var button, video_id, episodes_div, episode_item

  button = event.target

  video_id = button.getAttribute('x-episode-id')
  if (!video_id) return

  episodes_div = unsafeWindow.document.querySelector('div.' + DOM.constants.dom_classes.div_episodes)
  if (!episodes_div) return

  episode_item = episodes_div.querySelector('li[x-episode-id="' + video_id + '"]')
  if (!episode_item) return

  download_video(video_id, /* block_element= */ episode_item, /* old_button= */ button)
}

var make_download_show_video_button = function(video_id) {
  var button = make_element('button')

  button.setAttribute('x-episode-id', video_id)
  button.innerHTML = DOM.strings.button_download_video
  button.addEventListener("click", onclick_download_show_video_button)

  return button
}

var add_episode_div_buttons = function(episodes_div) {
  var episode_items = episodes_div.querySelectorAll('li[x-episode-id]:not(.info)')
  var episode_item, video_id, button

  for (var i=0; i < episode_items.length; i++) {
    episode_item = episode_items[i]

    video_id = episode_item.getAttribute('x-episode-id')
    if (!video_id) continue

    button = make_download_show_video_button(video_id)
    episode_item.appendChild(button)
  }
}

// -------------------------------------

var display_episodes = function() {
  var episodes_div, html

  reinitialize_dom()

  episodes_div = unsafeWindow.document.querySelector('div.' + DOM.constants.dom_classes.div_episodes)
  if (!episodes_div) return

  html = []
  if (state.series_info.title) {
    html.push('<h2>' + state.series_info.title + '</h2>')
  }
  if (state.series_info.description) {
    html.push('<blockquote>' + state.series_info.description + '</blockquote>')
  }
  html.push('<ul>' + state.all_videos.map(make_episode_listitem_html).join("\n") + '</ul>')
  episodes_div.innerHTML = html.join("\n")

  add_episode_div_buttons(episodes_div)
}

// ----------------------------------------------------------------------------- bootstrap

var init_episode = function() {
  if (state.video_info && state.video_info.video_id) {
    var $li = unsafeWindow.document.querySelector('li[x-episode-id="' + state.video_info.video_id + '"]')
    if (!$li) return
    $li.scrollIntoView()

    var $button = $li.querySelector('button[x-episode-id="' + state.video_info.video_id + '"]')
    if (!$button) return
    $button.click()
  }
}

var init = function() {
  state = inspect_dom()
  state.page_url   = unsafeWindow.location.href
  state.user_agent = (typeof GM_getUserAgent === 'function')
    ? GM_getUserAgent()
    : unsafeWindow.navigator.userAgent

  if (!state.series_info || !state.series_info.series_id || !state.all_videos || !Array.isArray(state.all_videos) || !state.all_videos.length) return

  display_episodes()
  init_episode()
}

// -------------------------------------

if (user_options.developer.debug)
  debugger;

init()
