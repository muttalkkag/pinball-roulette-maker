# Pinball Roulette Maker

웹에서 실행되는 네온 핀볼 룰렛 메이커입니다.

## 웹 실행

GitHub Pages에 올리면 `index.html`이 바로 실행됩니다.

## GitHub Pages 업로드용 파일

아래 파일과 폴더를 그대로 저장소에 업로드하세요.

```text
index.html
app.js
style.css
map/
ball/
README.md
LICENSE
NOTICE.md
```

`node_modules`, `release`, `dist`는 웹사이트용 업로드에 필요하지 않습니다.

## 맵

웹에서는 브라우저 보안 때문에 서버 폴더에 새 파일을 직접 저장할 수 없습니다.
기본맵은 `map/manifest.json`에 등록되어 자동으로 목록에 뜹니다.
사용자가 저장한 맵은 브라우저 LocalStorage에 저장됩니다.

새 기본맵 JSON을 추가할 때는 `map/` 폴더에 넣고 `map/manifest.json`에도 파일명을 추가하세요.

## 공 이미지

참가자 이름이 `1`이면 아래 파일을 자동으로 찾습니다.

```text
ball/1.jpg
ball/1.png
ball/1.webp
```

GitHub Pages에 이미지도 같이 올리면 웹에서도 공 안에 이미지가 표시됩니다.

## 조작

- 숫자키 1 / 2 / 3: 배속 변경
- Ctrl + 클릭: 구조물 선택
- Ctrl + C / V: 복사 / 붙여넣기
- Ctrl + Z: 되돌리기
- Q / E: 선택 구조물 회전

## Credits

Based on Marble Roulette by LazyGyu.

- Original project: https://github.com/lazygyu/roulette
- Modified and extended by: 무딸깍
- Development assistance: OpenAI ChatGPT

## License

MIT License. See `LICENSE`.
