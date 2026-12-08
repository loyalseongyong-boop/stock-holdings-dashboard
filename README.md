# 보유 주식 대시보드

계좌별·보유자별 평가액, 월·연 예상 배당, 세금을 한곳에서 보는 정적 웹 앱이다. Muse의 보유 주식 대시보드(Space)를 git으로 관리할 수 있게 옮긴 것이다.

## 실행 방법

```sh
# 1. 실제 데이터를 넣는다 (이 파일은 git에 안 올라간다)
cp data.sample.json data.json

# 2. 브라우저로 연다
open index.html
# 또는 로컬 서버로 실행한다
python3 -m http.server 8000
```

`data.json`은 로컬 파일이라 `file://`로 열면 브라우저가 fetch를 막을 수 있다. 그럴 때는 위처럼 로컬 서버로 실행한다.

## 시세 새로고침

```sh
node scripts/refresh-prices.mjs
```

Yahoo Finance 공개 차트 API로 보유 종목 시세와 달러·원 환율을 받아 `data.json`을 갱신하고, 오늘 날짜 스냅샷을 추가한다. API 키가 필요 없다.

## 기능

- **요약**: 계좌별 평가액·손익·연 배당, 보유자별(본인·배우자·자녀) 합계, 종목 목록(평가액 순)
- **수익**: 오늘·최근 7일·기록 전체 기간 수익, 종목별 손익
- **세금**: 계좌 유형별 배당 세금 추정 (일반 15.4%·미국 원천징수 15%·ISA 비과세·연금 과세이연)
- **배당**: 향후 12개월 월별 예상 배당, 종목별 연 배당·배당률
- **추이**: 전체 평가액 일별 추이 그래프와 기록
- **비중**: 종목·계좌·보유자·국내/해외 도넛 차트
- 필터: 전체/국내/해외, 보유자별

## 데이터 형식

`data.json` 구조:

- `accounts`: 계좌 목록. 각 계좌는 `name`, `broker`, `owner`(self/spouse/child), `type`(general/isa/pension), `holdings`를 가진다. 해외 종목은 `buy_fx_rate`(매수 환율)를 기록한다.
- `quotes`: 종목별 현재가 캐시 (`symbol`, `price`, `change`, `currency`).
- `dividends`: 종목별 배당 정보 (`amount_per_share`, `frequency`: annual/semiannual/quarterly/monthly, `pay_date`, `ex_date`, `yield_percent`).
- `fx`: 달러·원 환율 (`rate`, `as_of`).
- `snapshots`: 날짜별 전체 평가액·매입액 기록.
- `trades`: 매수·매도 기록 (참고용, 화면에는 쓰지 않는다).

## 개인정보 주의

`data.json`에는 실제 보유 내역이 들어간다. `.gitignore`에 들어 있어 git에 안 올라가지만, GitHub 같은 외부 저장소에 올릴 때는 공개 저장소에 올리지 말고 비공개 저장소를 쓴다.

## 라이선스

MIT
