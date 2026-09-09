"""Fetch daily OHLC, volume and open interest through AKShare. JSON in/out."""
import contextlib
import json
import re
import sys

SYMBOL_PATTERN = re.compile(r'^(CU|RB|AL|ZN|AU|AG|I|M|IF)(0|\d{4})$')


def main():
    symbols = json.loads(sys.stdin.read())
    if not isinstance(symbols, list) or not symbols or len(symbols) > 24 or any(not isinstance(s, str) or not SYMBOL_PATTERN.fullmatch(s) for s in symbols):
        raise ValueError('Unsupported symbol list')
    with contextlib.redirect_stdout(sys.stderr):
        import akshare as ak
        import requests

    # AKShare 1.18.64 has no timeout argument on this endpoint. Bound its
    # requests inside this short-lived worker; Node also bounds the process.
    original_request = requests.sessions.Session.request

    def bounded_request(self, method, url, **kwargs):
        kwargs.setdefault('timeout', (5, 10))
        return original_request(self, method, url, **kwargs)

    requests.sessions.Session.request = bounded_request
    result = {'version': ak.__version__, 'series': {}, 'errors': {}}
    for symbol in symbols:
        try:
            with contextlib.redirect_stdout(sys.stderr):
                frame = ak.futures_zh_daily_sina(symbol=symbol)
            required = {'date', 'open', 'high', 'low', 'close', 'volume', 'hold'}
            if not required.issubset(frame.columns):
                raise ValueError('Daily fields are missing')
            result['series'][symbol] = json.loads(frame.to_json(orient='records', date_format='iso'))
        except Exception as exc:
            result['errors'][symbol] = type(exc).__name__
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'error': type(exc).__name__}))
        sys.exit(1)
