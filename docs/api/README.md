# 공개 API 계약

> **현행 문서** · 확인 2027-01-02(API 2.49.0). 판을 올리거나 규칙을 바꾸면 같은 변경에서 고친다.

[로드맵](../status/ROADMAP-2026-11-23.md) §12 P2 2번이다. 기능을 FlowMat 밖의 서비스로 떼어 따로 배포하려면, 그 서비스와 FlowMat은 판이 붙은 공개 계약으로만 이어져야 한다. 첫 서비스를 떼기 전에 그 계약을 먼저 고정해 둔다.

- `openapi.json`은 서버가 내는 OpenAPI 문서다(`/api/v3/api-docs`). 비교가 흔들리지 않게 다음 셋을 손봤다.
  - 서버 주소를 뺐다.
  - `operationId`를 뺐다. springdoc은 이름이 겹치는 메서드에 찾은 순서대로 번호를 붙이므로, 컨트롤러 하나가 늘면 다른 이름이 바뀐다.
  - 키와 태그를 정렬했다.
- 판은 `OpenApiConfig.API_VERSION`이다. 지금은 2.49.0이다(2.49.0은 여러 고객별 단가를 비율이나 금액으로 보고 바꾸는 `POST /sales-prices/change`를 더한 것, 2.48.0은 고객별 단가, 고객 품번, 평소 공급처를 시트로 보고 저장하는 `POST /sales-prices/sheet`, `/customer-item-codes/sheet`, `/supplier-items/sheet`를 더하고 `GET /customer-item-codes`의 `partnerId`를 비울 수 있게 한 것, 2.47.0은 옮겨 오기 전의 받을 돈과 줄 돈 `/opening-balances`와 전표 응답의 `opening`, 매출 전표 응답의 `openingReference`, 거래처 원장의 `opening_balance`를 더한 것, 2.46.0은 한 달의 전표 없는 출하를 고객마다 보고 한 번에 전표로 내는 `GET`·`POST /sales-invoices/month-end`와 모든 고객의 거래 명세 `GET /partner-ledger/statements`를 더한 것, 2.45.0은 예상 재고에 열린 작업지시의 자재와 LOT 만료, 보낼 수 있는 기간 `shipWindows`, 자재를 계산할 수 없는 작업지시 `uncountedWorkOrders`를 더한 것, 2.44.0은 프로젝트 에디션의 응답에 다른 서비스로 옮긴 제품 `moves`를 더하고, ERP를 옮긴 프로젝트의 ERP 쓰기를 409로 거절하는 것, 2.43.0은 작업자 달력과 날짜·쉬는 날 이력의 쉬는 까닭을 소유자와 본인에게만 주는 것, 2.42.0은 회사 경비 `/company-expenses`, 매달 나가는 경비 `/expense-plans`, 입출금장 `GET /cash-book`, 자금 예정표의 `plannedOut`·`plansLeftOut`, 마감 미리보기의 `companyExpenses`를 더한 것, 2.41.0은 매출·매입 현황 `GET /trade-status`와 그 전표 `GET /trade-status/documents`를 더한 것, 2.40.0은 수주 줄의 `dueDate`, 확정 뒤 납기를 바꾸는 `/sales-orders/{salesOrderId}/due-dates`, 그 기록 `dateChanges`를 더한 것, 2.39.0은 고객 품번 `/customer-item-codes`와 수주·출하·매출 전표 줄의 `customerItemCode`·`customerItemName`을 더한 것, 2.38.0은 고객의 지난 단가 `GET /sales-orders/past-prices`를 더한 것, 2.37.0은 매입 부대비용 `/purchase-costs`와 손익 줄의 `extraCost`·`extraCostLeftOut`을 더한 것, 2.35.0은 수주의 모자란 것을 사는 `/sales-orders/{salesOrderId}/purchases`를 더한 것, 2.34.0은 삭제한 품목까지 id로 읽는 `GET /items/lookup`을 더한 것, 2.33.0은 예상 재고와 보낼 수 있는 날 `GET /projected-stock`을 더한 것, 2.32.0은 고객 환불의 쪽 읽기와 한 전표의 대손을 더한 것, 2.31.0은 연체 독촉 기록 `/collection-contacts`와 `GET /overdue-customers`, 오늘 할 일의 `brokenPromises`를 더한 것, 2.30.0은 프로젝트 멤버에 이름 `userName`을 더한 것, 2.29.0은 자금 예정표 `GET /cash-forecast`를 더한 것, 2.28.0은 지급 되돌림의 쪽 읽기를 더한 것, 2.27.0은 오늘 할 일 `GET /today-work`를 더한 것, 2.26.0은 고객별 수량·기간 단가 `/sales-prices/tiers`를 더하고 단가 없이 보낸 견적 줄을 그 단가로 채우는 것, 2.25.0은 도면 밑그림 파일 `/workflows/{workflowId}/drawing-images/{imageId}`를 더한 것, 2.24.0은 생산 실행·흐름 실행·영업 기회의 쪽 읽기와 단계마다의 합을 더한 것, 2.23.0은 도면 저장 버전 7을 받는 것, 2.22.0은 전표 없는 입고를 지난 날짜로 읽는 `asOf`와 CSV `GET /purchase-invoices/unbilled/export`를 더한 것, 2.21.0은 검사·불량·부적합·창고 작업의 쪽 읽기와 부적합 목록의 거르기를 더한 것, 2.20.0은 LOT의 만료 전망과 입고 검사로 거르기를 더한 것, 2.19.0은 위치마다 담은 재고와 위치로 좁힌 재고를 더한 것, 2.18.0은 마이너스 매입 전표 `/purchase-credit-notes`와 지급 되돌림 `/supplier-refunds`를 더한 것, 2.17.0은 재고 원장의 쪽에 재고의 위치와 LOT 번호를 더한 것, 2.15.0은 재고·LOT의 쪽 읽기와 재고 합계, 한 품목의 재고를 더한 것, 2.14.0은 전표 없는 입고를 여러 건 한 번에 닫는 `POST /purchase-invoices/unbilled/close`를 더한 것, 2.13.0은 입금·지급의 쪽 읽기와 남은 입금을 더한 것, 2.12.0은 작업지시의 쪽 읽기·열린 것·건수와 실행의 `workOrderNumber`를 더한 것, 2.11.0은 편집 문서의 `layouts`를 더한 것, 2.10.0은 전표를 받지 않을 입고의 닫기·열기와 닫은 목록을 더한 것, 2.9.0은 수주·매출 전표·매입 전표를 쪽으로 찾는 `/search`와 합계를 더한 것, 2.7.0은 발주를 쪽으로 찾는 `/purchase-orders/search`와 그 합계를 더한 것, 2.6.0은 월 마감 `/period-closes`를 더한 것, 2.5.0은 전표 없는 입고 `GET /purchase-invoices/unbilled`를 더한 것, 2.4.0은 입금 가져오기의 `skip`을 더한 것, 2.3.0은 거래처 원장 `GET /partner-ledger`를 더한 것, 2.2.0은 입금 가져오기의 `duplicateOf`·`allowDuplicate`를 더한 것, 2.1.0은 받는 분 이름 기억의 경로를).

## 스키마 이름

안쪽 타입의 스키마는 바깥 타입의 이름을 앞에 붙인다(`SalesInvoiceResponse.Line` → `SalesInvoiceResponseLine`). 바깥에 있는 타입의 이름은 클래스 이름 그대로다. 이름은 `SchemaNames` 한 곳에서 짓고, `OpenApiContractTest`는 이름 하나가 자바 타입 둘을 가리키면 두 타입을 보여 주며 실패한다. 그때는 타입 하나의 이름을 바꾼다.

### 2.0.0 (2026-12-23)

- **까닭.** springdoc은 안쪽 레코드를 바깥 이름 없이 불렀다. `Line`, `Row`, `Shift`처럼 이름이 같은 타입이 스키마 하나로 합쳐져, 문서가 그중 하나의 필드만 보여 줬다. 겹친 이름이 24개였고 가장 많은 것은 `Line`(타입 44개)이었다.
- **바뀐 것.** 안쪽 타입의 스키마 이름이 모두 바뀌고, 합쳐졌던 것이 나뉘어 스키마가 836개에서 945개가 됐다. 게시된 이름이 사라지므로 큰 판을 올렸다.
- **바뀌지 않은 것.** 경로(437개)와 메서드, 실제 요청과 응답. 서버는 전과 같은 JSON을 주고받는다.
- 1.0.0의 문서로 클라이언트 코드를 만든 곳은 다시 만들어야 한다. 타입 이름이 달라지고, 전에 잘못 적힌 필드가 맞게 바뀐다.

## 검사

`OpenApiContractTest`(백엔드 테스트)가 서버의 문서와 `openapi.json`을 비교한다.

- **같지 않으면 실패한다.** HTTP API의 변화가 모두 리뷰에서 diff로 보인다. 일부러 바꿨다면 아래 명령으로 파일을 다시 쓰고, 같은 PR에 넣는다.
- **깨는 변경이면 큰 판을 올려야 한다.** 게시된 작업(메서드와 경로), 스키마, 스키마의 필드가 사라지는 것이 깨는 변경이다. 이때 `API_VERSION`의 첫 숫자가 `openapi.json`의 것보다 커야 한다.
  - 더하는 것(새 경로, 새 필드)은 판을 올리지 않아도 된다.
  - 필드를 필수로 바꾸거나 타입을 바꾸는 것은 이 검사가 잡지 못한다. 리뷰에서 diff로 본다.
- PR의 백엔드 테스트는 이미 통과한 클래스를 건너뛰지만([CI가 다시 돌리지 않는 것](../operations/ci-selection.md) §3), 이 테스트는 늘 돈다. springdoc은 컨트롤러를 실행하지 않고 읽기만 하므로, 바뀐 컨트롤러가 이 테스트를 다시 돌게 하지 못하기 때문이다. `backend.yml`은 이 파일만 바뀌어도 돈다.

```bash
cd flowmat_backend && ./gradlew test --tests org.myweb.flowmat.OpenApiContractTest -Dopenapi.update=true
```

## 이 계약을 쓰는 곳

- 지금은 FlowMat의 화면뿐이다. 화면은 같은 저장소에서 같이 바뀐다.
- 따로 배포하는 첫 단위는 flowmat-ai의 순서 최적화 서비스로 잡혀 있다(로드맵 §12 P2 3번). 그 서비스는 이 파일의 판을 보고 맞춘다.
