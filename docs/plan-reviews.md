
## Poly reply (pasted by Heebin, Dec 15 18:20 KST)
- Go Doodle Live, narrowed to "sketch tool that keeps a character's face while setting expression and motion". Demo moment: "우비 입은 심술쟁이 고양이" is drawn, the same cat smirks, then exports as a sprite sheet. If free prompts give poor art, narrow to one character family (cats) rather than switching apps.
- Spec: no regenerate per keystroke; one Generate, outline first; palette/expression/motion adjusted locally. Validate and add only complete shapes from the stream; keep last good render if the stream stalls.
- One deliverable: PNG 3-frame sprite sheet. Drop GIF/MP4, variations, share link, outfit regen. Verify early that line boil shows in exported PNG (biggest risk). HUD: click to first shape, click to complete.
- Building with Nexus is separate from the app calling the Fireworks API. Check API pricing and real streaming on the deployed URL early. Server-side rate/output limits; a labeled recorded-example replay for judges.
- Schedule: Dec 15 night first Nexus session "real input -> one shape", log Nexus work from day 1. Dec 16 full loop (generate, wobble, export PNG), unseen prompts and failures, narrow if inconsistent. Dec 17 rest. Dec 18 deploy, fresh-browser test, replay when limit hit. Dec 19 video. Dec 20 Heebin review, repo public, submit. Dec 21 16:59 buffer.
- Only (1) now. (2) after Doodle Live is deployed. Enter with open-weight-only. (3) after submission with actual models logged. (4) only if demo work satisfies a challenge.
- North star: unseen sentence -> liked expression -> usable sheet.


## Duet reply (Claude Duet "Everything" chat, message delivered 18:05 KST, read from window captures ~18:24 KST)

Doodle Live는 그대로 가는 게 좋다고 봐요. 가장 큰 위험은 빠른 오픈 모델이 만드는 SVG 캐릭터가 볼품없을 수 있다는 점이고, 이건 첫날에 확인해야 해요.

아래 의견은 보내 주신 스펙과 규칙 요약만 보고 드린 거예요. 대회 규칙 원문은 다시 읽지 않았어요.

(a) 이길 만한가
• 강점: 속도가 화면에서 바로 보여요. 이번 대회 주제인 "Ultra-fast"와 맞고, 데모 영상으로 보여 주기도 쉬워요.
• 약점: LLM이 SVG를 그리는 것 자체는 새롭지 않아요. 그래서 독창성 점수는 "타이핑하는 동안 다시 그려지는 캐릭터 + 라인 보일 + 게임용 스프라이트 내보내기"를 하나로 묶은 데서 나와야 해요.
• 대안: 남은 6일 동안 이보다 확실히 나은 안은 떠오르지 않아요. 아이디어를 바꾸기보다 "게임잼용 대기 동작 스프라이트"로 대상을 좁혀 이야기를 날카롭게 만드는 쪽을 권해요.

(b) 위험 요소
• 출력 품질: 모델이 40개 이하 경로로 그린 캐릭터가 조악하면 다른 걸 다 잘 만들어도 데모가 약해 보여요. 오늘 밤 모델 2~3개에 프롬프트 10개씩 돌려서 SVG 유효율, 첫 경로까지 걸리는 시간, 초당 토큰을 재 보세요.
• 스트리밍 파싱: 완성되지 않은 path의 d 속성을 그리면 화면이 깨져요. 닫힌 요소만 그리면 파서를 훨씬 단순하게 만들 수 있어요.
• 400ms마다 다시 호출: 진행 중인 요청을 AbortController로 취소하지 않으면 응답이 뒤섞이고 비용도 쌓여요.
• 새니타이저: 허용 목록을 직접 짜기보다 DOMPurify의 SVG 프로필을 쓰면 코드가 줄고 더 안전해요. 테스트는 그대로 두고요.
• GIF 내보내기: SVG 필터를 캔버스로 래스터화하는 과정이 브라우저마다 다르게 나올 수 있어요. 스프라이트 시트를 먼저 완성하고 GIF는 그다음에 하세요. 한 줄 요약에 있는 MP4는 MVP 목록에 없으니 빼는 게 맞아요.
• 공개 데모 비용: 공개 URL로 남들이 희빈 님 키를 써서 호출할 수 있어요. 호출 제한과 max_tokens 상한을 넣어 두세요.
• API 비용 범위: Nexus Pass가 코딩 에이전트 사용량만 덮는지, 앱이 실행 중에 부르는 Fireworks API 호출까지 덮는지 확인이 필요해요. 저는 확인하지 못했어요.
• 일정: 계획상 14~15일에 nexus login과 뼈대가 끝나야 하는데 아직 로그인 전이라 하루쯤 밀린 상태예요. 배포도 18일로 잡혀 있는데, 첫날 바로 해 두는 편이 안전해요.

(c) 제가 짠다면 (KST)
1. 15일 저녁: nexus login, 모델 비교 실험, 모델 확정. 이 작업도 Nexus 사용 기록으로 남아요.
2. 16일: 뼈대, /api/draw 스트리밍, 새니타이저와 테스트, 닫힌 요소만 그리기, Vercel 배포까지.
3. 17일: 공식 휴식일.
4. 18일: 라인 보일, 대기 동작, 속도 표시, 스프라이트 시트 내보내기.
5. 19일: GIF 내보내기, 4개 변형 동시 생성(속도를 보여 주기 좋아서 확장 기능 중 이것만 넣어요). 그날 밤에 기능을 동결해요.
6. 20일: 영상, README, 가린 대시보드 스크린샷, 제출 초안, 저장소 공개 승인.
7. 21일 오전: 여유 시간으로 비워 두고 정오 전에 제출해요.

일관성 고정과 공유 링크는 빼시길 권해요.

(d) 1~4번 조정
• 1번: 그대로 둬요.
• 2번: 토큰 절약 취지는 좋아요. 다만 Dark Factory는 22일 새벽 2시 마감이라 Doodle Live 마지막 이틀과 겹쳐요. Pro 사용량 한도가 있다면 Dark Factory를 돌리다 정작 Doodle Live에 쓸 몫이 부족해질 수도 있어요. Doodle Live 동결(19일 밤) 뒤에 Dark Factory에 집중하시거나, 둘 중 하나를 고르시길 권해요. Dark Factory 규칙이 특정 도구(BAND Desktop)를 요구하는지도 확인해 보세요.
• 3번: 따로 실험하지 말고 15일 모델 비교 실험 데이터를 그대로 글 소재로 쓰세요. 일이 하나 줄어요.
• 4번: 챌린지가 아직 공개되지 않았으니 계획에 넣지 말고, 공개되면 그때 판단하세요.
• 더할 것: 공개 데모 호출 제한, 그리고 앱 호출 비용이 Nexus Pass에 포함되는지 확인하기.

(Transcribed from screenshots via macOS Vision OCR, checked against the images. Duet did not start coding.)
