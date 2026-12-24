// String objects
void setup() {
  Serial.begin(9600);
  String s = String(1) + 2 + 3.5; Serial.println(s);
  Serial.println(String(255, HEX)); Serial.println(String(5, BIN)); Serial.println(String(3.14159, 3)); Serial.println(String(2.5));
  String q = "q"; q += 3; q += 'c'; q += 1.5; Serial.println(q);
  String t = "LED=ON,13"; Serial.println(t.length()); Serial.println(t.indexOf('=')); Serial.println(t.indexOf("x"));
  Serial.println(t.substring(4, 6)); Serial.println(t.substring(7).toInt() + 1); Serial.println(t.charAt(0)); Serial.println(t[1]);
  Serial.println(t.startsWith("LED")); Serial.println(t.endsWith("ON")); Serial.println(t == "LED=ON,13"); Serial.println(t.equalsIgnoreCase("led=on,13"));
  t.replace("ON", "OFF"); Serial.println(t); t.toLowerCase(); Serial.println(t); t.toUpperCase(); Serial.println(t);
  String p = "  hi  "; p.trim(); Serial.println(p); Serial.println(p + "!"); p.remove(1); Serial.println(p);
  Serial.println(String("3.75").toFloat()); Serial.println(String("abc").toInt()); Serial.println(String("a") < String("b"));
  char b[6]; q.toCharArray(b, 3); Serial.println(b); p.setCharAt(0, 'H'); Serial.println(p); Serial.println(t.lastIndexOf('F'));
  String e; Serial.println(e.length() == 0);
  Serial.println("#END");
}
void loop() {}
