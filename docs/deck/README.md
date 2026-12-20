# Sunumu yeniden üretme

`GEOPATH-ilerleme-sunumu.pdf` dosyası `deck/deck.html` üzerinden üretilir.

```bash
npm i -D playwright-core    # yalnızca ilk seferde
node docs/deck/build.mjs
```

`build.mjs` slaytları 1280×720 px olarak tarayıcıda açar, konsolda kaçak HTML
işaretlemesi olup olmadığını kontrol eder ve PDF'i `docs/` altına yazar.

## Slayt yapısı (24 sayfa)

| # | Bölüm | İçerik |
| --- | --- | --- |
| 01 | Kapak | Proje adı, ekip, danışman, özet metrikler |
| 02 | İçindekiler | Sunum akışı + sunum kuralları |
| 03 | 01 | Problem, hedef kitle, çözüm yaklaşımı, proje amacı |
| 04 | 01 | SMART hedefler (H1–H9), kapsam içi/dışı |
| 05 | A1 | Teknoloji yığını ve seçim gerekçeleri |
| 06 | A2 | Tamamlanan görevler (G1–G6) |
| 07 | A3 | Kalan görevler (R1–R8), riskler, yol haritası |
| 08 | A4 | Güncellenmiş Gantt şeması + kritik yol |
| 09 | A5 | Çalışma günlüğü (19 oturum, 83 saat) |
| 10 | B1 | Danışman görüşmeleri tablosu |
| 11 | B2 | İşlevsel gereksinimler (FR-01…16) |
| 12 | B2 | İşlevsel olmayan gereksinimler + kalite senaryoları |
| 13 | C1 | Geliştirme süreci (3 iterasyon) + iterasyon çıktıları |
| 14 | C1 | Katmanlı mimari ve veri akışı |
| 15 | C1 | UML kullanım senaryosu diyagramı |
| 16 | C1 | UML sınıf diyagramı |
| 17 | C1 | UML sıralama diyagramı |
| 18 | C1 | Akış şeması — analiz hattı |
| 19 | C1 | Akış şeması — A* rota algoritması |
| 20 | C2 | ER diyagramı (PK/FK, tüm ilişkiler) |
| 21 | C3 | Arayüz demosu 1/2 (hareketlilik, arazi) |
| 22 | C3 | Arayüz demosu 2/2 (rota, konuşlanma, istihbarat) + kod |
| 23 | C4 | Test planı ve sonuçlar (14 birim + 3 E2E) |
| 24 | Kapanış | Özet, sıradaki adımlar, canlı demo |

## Notlar

- Diyagramlar (UML, akış, ER, Gantt) SVG/CSS ile çizildi — harici görsel
  bağımlılığı yok, metin seçilebilir ve ölçeklenebilir.
- Ekran görüntüleri `deck/img/` altında JPEG olarak durur.
- Slayt dili Türkçe; kod blokları ve teknik terimler İngilizce bırakıldı.
- Rakamlar çalışan sürümden alınmıştır. **Model doğrulaması yapılmadığı**
  slayt 12, 23 ve 24'te açıkça belirtilir.
