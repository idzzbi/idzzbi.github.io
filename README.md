# 생활·금융 계산기 모음 — idzzbi.github.io

설치도 회원가입도 없이 브라우저에서 바로 쓰는 **무료 생활·금융 계산기**를 모아 두는 홈페이지입니다.
GitHub Pages의 사용자 사이트(User Site)로, `main` 브랜치 루트(`/`)가 그대로 배포됩니다.

- 홈: <https://idzzbi.github.io/>
- 관심종목 대시보드: `/stock-dashboard/` — 국내·미국 관심 종목 현재가·등락·1개월 차트·관련 뉴스
- 도구 6종: 연말정산 카드 공제(`/year-end-tax-calc/`) · 연봉 실수령액(`/salary-calc/`) · 대출 이자·중도상환(`/loan-calc/`) · 자동차 유지비(`/car-cost-calc/`) · 전기요금(`/electric-bill-calc/`) · 퇴직금·실업급여(`/severance-calc/`)

## 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 도구 포털 홈페이지. 외부 CDN·폰트 없이 이 파일 하나로 동작(반응형, `lang="ko"`) |
| `stock-dashboard/` | 관심 종목 주식 대시보드 (`index.html` + 시세·차트·뉴스 데이터 `data.json`) |
| `year-end-tax-calc/`, `salary-calc/`, `loan-calc/`, `car-cost-calc/`, `electric-bill-calc/`, `severance-calc/` | 각 도구의 단일 `index.html` (하위 폴더 배포) |
| `sitemap.xml` | 홈과 각 도구 페이지의 URL 목록 |
| `robots.txt` | 전체 크롤링 허용 + 사이트맵 위치 |
| `ads.txt` | 구글 애드센스 게시자 확인 |
| `.nojekyll` | GitHub Pages가 Jekyll 처리를 하지 않도록 함(정적 파일 그대로 배포) |

연말정산 계산기(`year-end-tax-calc/`)는 이 저장소로 통합되어 사용자 사이트(`https://idzzbi.github.io/year-end-tax-calc/`)에서 함께 배포됩니다.

## 새 도구 추가하기

1. 이 저장소에 `<도구이름>/index.html` 폴더를 만들어 단일 HTML로 도구를 만듭니다.
   - `lang="ko"`, 반응형, 라이트/다크 모드, 상단·하단 `← 도구 전체보기`(`https://idzzbi.github.io/`) 버튼, 애드센스 스크립트, 네이버·구글 소유확인 메타태그, **적용 기준 안내**를 함께 넣습니다.
2. `index.html`의 도구 그리드에 카드를 하나 더하고 개수를 맞춥니다.
3. `sitemap.xml`에 새 URL을 추가합니다.
4. `git push origin main` 후 배포(보통 1분 이내)를 확인합니다.

## 배포

```sh
git add -A
git commit -m "도구 추가"
git push origin main
```

GitHub Pages는 `main` 브랜치 루트에서 배포됩니다(Settings → Pages → Source: Deploy from a branch / `main` / `/ (root)`).
커밋 작성자는 `idzzbi <idzzbi@users.noreply.github.com>`을 사용합니다.

## 원칙

- 입력값은 서버로 전송하지 않고 브라우저 안에서만 계산합니다.
- 계산 근거(기준연도·요율·구간)를 화면의 `적용 기준 안내`에 표시합니다.
- 외부 CDN·폰트는 쓰지 않고, 페이지 운영을 위한 **구글 애드센스 스크립트만** 넣습니다. 광고 사실과 쿠키 사용은 홈페이지 안내 문구에 밝힙니다.
- 이 저장소에는 개인 식별 정보(실명·직장·연락처·이메일)를 넣지 않습니다.

## 검색엔진 소유권 확인

`<head>`에 아래 두 메타태그가 적용되어 있습니다.

```html
<meta name="naver-site-verification" content="..." />
<meta name="google-site-verification" content="..." />
```

- **네이버 서치어드바이저**는 호스트 단위(`https://idzzbi.github.io`)만 등록할 수 있어 이 루트 페이지가 확인용으로 쓰입니다.
- 값을 바꿀 때는 홈페이지와 각 도구 페이지의 `<head>`를 함께 고칩니다.

## 라이선스

콘텐츠와 코드는 자유롭게 참고하셔도 됩니다.
