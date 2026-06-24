# 웹 배포 수정 내역

- 기본맵 파일명을 GitHub Pages에서 안전한 영문 파일명으로 변경했습니다.
  - `map/bar_basic_v1.json`
  - `map/slide_basic_v1.json`
- `map/manifest.json`도 위 파일명을 기준으로 수정했습니다.
- 기본맵 불러오기 실패 시에도 기본 파일명을 다시 시도하도록 보강했습니다.
- 공 이미지는 `ball/참가자이름.jpg`, `.jpeg`, `.png`, `.webp` 순서로 자동 검색하도록 수정했습니다.
- 사용자가 저장하는 맵은 서버가 아니라 브라우저 LocalStorage에 저장됩니다.
- JSON 내보내기/가져오기를 통해 이용자 본인 PC에 맵 파일을 저장하고 다시 불러올 수 있습니다.

## GitHub Pages 업로드 주의

압축 파일 자체가 아니라 압축을 푼 안쪽 파일들을 저장소 루트에 올려야 합니다.

정상 구조:

```text
index.html
app.js
style.css
map/
  manifest.json
  bar_basic_v1.json
  slide_basic_v1.json
ball/
README.md
LICENSE
NOTICE.md
```
