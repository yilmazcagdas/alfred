// Kelime listesini Zemberek-NLP (Apache 2.0) ile çözümler. Yalnızca geliştirici makinesinde, liste üretirken koşar;
// plugin'e girmez. Kullanım: scripts/zemberek/README.md
// Girdi: "kelime sıklık" satırları (sık olan önce). Çıktı: kelime<TAB>sıklık<TAB>tür
// (ok = Türkçe kelime, prop = yalnızca özel ad/kısaltma olarak çözümlendi, no = çözümlenemedi).
import zemberek.morphology.TurkishMorphology;
import zemberek.morphology.analysis.SingleAnalysis;
import zemberek.morphology.analysis.WordAnalysis;
import zemberek.core.turkish.SecondaryPos;

import java.io.BufferedReader;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

public class Validate {
  public static void main(String[] args) throws Exception {
    TurkishMorphology morphology = TurkishMorphology.createWithDefaults();
    int min = Integer.parseInt(args[2]);
    Pattern word = Pattern.compile("^[a-zçğıöşüâîû]{2,}$");
    List<String[]> items = new ArrayList<>();
    try (BufferedReader r = Files.newBufferedReader(Paths.get(args[0]))) {
      String line;
      while ((line = r.readLine()) != null) {
        String[] p = line.trim().split(" ");
        if (p.length != 2) continue;
        if (Integer.parseInt(p[1]) < min) break;
        if (word.matcher(p[0]).matches()) items.add(p);
      }
    }
    String[] out = new String[items.size()];
    IntStream.range(0, items.size()).parallel().forEach(i -> {
      String w = items.get(i)[0];
      WordAnalysis analysis = morphology.analyze(w);
      String kind = "no";
      for (SingleAnalysis s : analysis) {
        SecondaryPos sp = s.getDictionaryItem().secondaryPos;
        if (sp == SecondaryPos.ProperNoun || sp == SecondaryPos.Abbreviation) {
          if (kind.equals("no")) kind = "prop";
        } else {
          kind = "ok";
          break;
        }
      }
      out[i] = w + "\t" + items.get(i)[1] + "\t" + kind;
    });
    Files.write(Paths.get(args[1]), Arrays.asList(out));
    System.out.println(items.size() + " kelime çözümlendi");
  }
}
