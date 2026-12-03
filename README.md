# 생활·금융 계산기 모음 — idzzbi.github.io

설치도 회원가입도 없이 브라우저에서 바로 쓰는 **무료 생활·금융 계산기**를 모아 두는 홈페이지입니다.
GitHub Pages의 사용자 사이트(User Site)로, `main` 브랜치 루트(`/`)가 그대로 배포됩니다.

- 홈: <https://idzzbi.github.io/>
- 첫 번째 도구: [2026 연말정산 카드 공제 · 체감 환급 계산기](https://idzzbi.github.io/year-end-tax-calc/)

## 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 도구 포털 홈페이지. 외부 CDN·스크립트·폰트 없이 이 파일 하나로 동작(반응형, `lang="ko"`) |
| `sitemap.xml` | 홈과 각 도구 페이지의 URL 목록 |
| `robots.txt` | 전체 크롤링 허용 + 사이트맵 위치 |
| `.nojekyll` | GitHub Pages가 Jekyll 처리를 하지 않도록 함(정적 파일 그대로 배포) |

## 검색엔진 소유권 확인 태그 넣는 위치

`index.html`의 `<head>` 안, `<meta name="author" ...>` 바로 아래에 **주석 슬롯**이 있습니다.
발급받은 값을 그 자리에 넣고 주석 표시를 지우면 됩니다.

```html
<!-- 검색엔진 소유권 확인 메타태그 슬롯 (네이버 서치어드바이저 · 구글 서치콘솔)
     발급받은 확인값을 아래 한 줄에 채운 뒤, 이 주석의 여는 표시와 닫는 표시를 지우면 바로 적용됩니다.
<meta name="naver-site-verification" content="여기에_네이버_발급값" />
<meta name="google-site-verification" content="여기에_구글_발급값" />
-->
```

- **네이버 서치어드바이저**: 사이트 등록 → 소유확인 → `HTML 태그` 선택 → `<meta name="naver-site-verification" content="...">` 값을 위 슬롯에 넣습니다.
  네이버는 하위 폴더를 등록하지 못하고 호스트 단위(`https://idzzbi.github.io`)만 받으므로, 이 루트 페이지가 있어야 확인이 통과됩니다.
- **구글 서치콘솔**: `URL 접두어`에 `https://idzzbi.github.io/`를 넣고 `HTML 태그` 방식을 고른 뒤 `google-site-verification` 값을 넣습니다.

태그를 고친 뒤에는 `git commit` → `git push origin main` → GitHub Pages 재배포(보통 1분 이내) 후
소유확인을 누르면 됩니다.

## 새 도구 추가하기

1. 도구를 별도 저장소(`<도구이름>/index.html`)로 배포해 `https://idzzbi.github.io/<도구이름>/` 주소를 만듭니다.
2. `index.html`의 `지금 쓸 수 있는 도구` 영역에 카드를 하나 더하고, `곧 추가되는 도구` 목록에서 해당 항목을 뺍니다.
3. `sitemap.xml`에 새 URL을 추가합니다.
4. `git push origin main`.

## 배포

```sh
git add -A
git commit -m "도구 포털 홈페이지"
git push origin main
```

GitHub Pages는 `main` 브랜치 루트에서 배포됩니다(Settings → Pages → Source: Deploy from a branch / `main` / `/ (root)`).
커밋 작성자는 `idzzbi <idzzbi@users.noreply.github.com>`을 사용합니다.

## 원칙

- 입력값은 서버로 전송하지 않고 브라우저 안에서만 계산합니다.
- 광고·추적 스크립트, 외부 CDN을 넣지 않습니다.
- 계산 근거(기준연도·공제율·한도)를 화면에 표시합니다.
- 이 저장소에는 개인 식별 정보(실명·직장·연락처·이메일)를 넣지 않습니다.

## 라이선스

콘텐츠와 코드는 자유롭게 참고하셔도 됩니다.
