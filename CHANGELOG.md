# Değişiklik Günlüğü

**ticimax-mcp** ([Switas Consultancy](https://switas.com)) projesindeki önemli değişiklikler bu dosyada listelenir.

## [Yayımlanmadı]

### Eklenenler

- `ticimax_sales_summary`: `saat` ve `kampanya` gruplamaları; `baslangicSaati` / `bitisSaati` (HH:mm) ile saatli aralık, `saatAraligi` ("22-10" gibi, gece yarısını geçebilir) ile her gün tekrarlayan saat penceresi ve `kampanyaIcerir` ile yalnızca belirli kampanyanın uygulandığı siparişlerin sayılması. Gece kampanyası gibi saat bazlı kampanyaların cirosu tek çağrıda hesaplanabilir.

## [0.1.0] - 2026-11-28

### Eklenenler

- İlk sürüm. Geliştiren: Switas Consultancy (https://switas.com). Ticimax için resmi olmayan bir entegrasyondur.
- Sunucu başlığında, talimatlarda, bağlantı ve açılış sayfalarında "Resmi Olmayan" ibaresi.
- Ticimax web servislerinin (UrunServis, SiparisServis, UyeServis, CustomServis) 240 operasyonunun tamamını kapsayan stdio MCP sunucusu:
  - WSDL'den üretilen katalog (`catalog/ticimax-catalog.json`) ve yenileme betikleri (`npm run wsdl:fetch`, `npm run catalog`)
  - Şemaya göre sıralı ve doğrulanmış SOAP 1.1 zarfı, yanıtın JSON'a çevrilmesi
- Mağaza bilgileri: `TICIMAX_STORE_URL` (normalleştirme, yalnızca https, SSRF koruması) ve `TICIMAX_API_KEY` (yetki kodu).
- Genel araçlar: `ticimax_server_info`, `ticimax_search_operations`, `ticimax_describe_operation`, `ticimax_call_operation`.
- İş akışı araçları: ürün arama/detay, kategori ve marka listesi, düşük stok raporu, sipariş arama/detay, satış özeti, üye arama, tanım listeleri, önizlemeli stok ve fiyat güncelleme, sipariş durumu, kargo takip numarası.
- `TICIMAX_TOOLSETS` ile her operasyon için isteğe bağlı ayrı araç.
- Beş seviyeli risk politikası (read / write / destructive / external / sensitive) ve `confirm` onayı.
- Müşteri kişisel verilerinin maskelenmesi (`TICIMAX_MASK_PERSONAL_DATA`), parola/kart/yetki kodunun her zaman gizlenmesi.
- Vercel'de uzak çalışma modu:
  - Çok mağazalı mod: kullanıcı bağlantı ekranında mağaza adresi ve yetki kodunu girer, bilgiler canlı doğrulanır ve AES-256-GCM ile şifrelenip erişim anahtarında taşınır (veritabanı yok)
  - Tek mağazalı mod: ortam değişkenleri + `MCP_AUTH_TOKEN`
  - OAuth 2.1 (PKCE zorunlu, dinamik istemci kaydı), kullanıcı seçimli izin düzeyi ve sunucu tavanı
- Commit öncesi kanca ve CI'da gizli bilgi taraması (gitleaks), Dependabot.
