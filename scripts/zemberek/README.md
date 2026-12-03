# Kelime listesini Zemberek ile temizleme

Metin aracının sözlüğü (`src/lib/tr-words.ts`) altyazı sıklık listesinden çıkar. Altyazıda yazım hataları da
geçtiği için ("va", "zel", "bişey") liste önce Zemberek-NLP ile süzülür: yalnızca Türkçe diye çözümlenen kelimeler
sözlüğe girer. Zemberek yalnızca bu adımda, geliştirici makinesinde koşar; plugin'e girmez.

Gerekenler (sisteme kurulmaz, geçici klasöre indirilir):
- Java 17 JRE (Eclipse Temurin)
- Zemberek 0.17.1 jar'ları (`zemberek-morphology`, `-core`, `-tokenization`, `-lm`, `-lang-id`; ahmetaa/maven-repo)
  ve bağımlılıkları (guava 25.1-jre, caffeine 2.6.2, protobuf-java 3.9.0, antlr4-runtime 4.7; Maven Central)
- `tr_full.txt` (hermitdave/FrequencyWords, content/2018/tr)

```sh
java -Xmx6g -cp "<jar'lar>" scripts/zemberek/Validate.java tr_full.txt assets/words/tr_valid.tsv 3
npm run words && npm run build
```
