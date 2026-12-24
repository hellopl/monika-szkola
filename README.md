# Monika szkoła

Darmowe ćwiczenia do nauki języka polskiego w szkole podstawowej: dyktanda,
ortografia, gramatyka, interpunkcja. Każde ćwiczenie to osobna strona,
którą można wysłać innym uczniom i rodzicom.

- Zdania są czytane na głos (polski głos urządzenia).
- Odpowiedzi są sprawdzane od razu, a błędy pokazane litera po literze.
- **Mój ogród słów**: każdy ćwiczony wyraz rośnie jak roślina, gdy uczeń pamięta go po przerwie
  (1, 3, 7, 14 i 30 dni). Trudne wyrazy wracają częściej. Wystarczy kilka minut dziennie.
- **W zeszycie**: całe dyktando pisane ręcznie, tak jak w szkole, i samodzielne sprawdzenie.
- Postępy są zapisane tylko w przeglądarce ucznia. Nic nie jest wysyłane.
- Działa na telefonie, tablecie i komputerze, bez logowania i bez instalacji.

## Ćwiczenia

Pełna lista jest na stronie głównej (GitHub Pages). Każde ćwiczenie ma swój adres, np.
`…/monika-szkola/dyktanda/2026-11-30/`.

## Jak to jest zbudowane

```
index.html              strona główna – lista ćwiczeń z cwiczenia.js
cwiczenia.js            spis wszystkich ćwiczeń
wspolne/szkola.js       wspólny silnik: dyktando, quiz, zasada, ściąga, ogród słów
wspolne/szkola.css      wspólny wygląd
powtorka/index.html     „Mój ogród słów” – powtórka wyrazów ze wszystkich ćwiczeń
<kategoria>/<nazwa>/index.html   jedno ćwiczenie = same dane dla Szkola.start({...})
```

Kategorie: `dyktanda`, `ortografia`, `gramatyka`, `interpunkcja`, `czytanie`, `matematyka`, `inne`.

Bez budowania i bez zależności – wystarczy otworzyć `index.html` w przeglądarce.

## Licencja

MIT – można dowolnie używać, kopiować i zmieniać.
