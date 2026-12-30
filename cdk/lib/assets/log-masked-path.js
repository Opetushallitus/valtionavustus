import cf from 'cloudfront'

function handler(event) {
  const request = event.request
  cf.logCustomData(request.uri.replace(/([0-9a-f]{6})[0-9a-f]{54}([0-9a-f]{4})/g, '$1***$2'))
  return request
}
