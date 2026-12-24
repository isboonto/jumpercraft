// String functions with a position outside the text
void setup() {
  Serial.begin(9600);
  String t = "hello", e;
  Serial.println((int)t.charAt(10));
  Serial.println((int)t[-1]);
  Serial.println(t.substring(-1));
  Serial.println(t.substring(1, -1));
  Serial.println(t.substring(3, 1));
  Serial.println(t.substring(2, 99));
  Serial.println(t.substring(9));
  Serial.println(t.indexOf('l', -5));
  Serial.println(t.indexOf('l', 3));
  Serial.println(t.indexOf('h', 5));
  Serial.println(t.indexOf(""));
  Serial.println(e.indexOf(""));
  Serial.println(t.lastIndexOf('l'));
  Serial.println(t.lastIndexOf('l', 2));
  Serial.println(t.lastIndexOf("lo"));
  Serial.println(t.lastIndexOf("l", 99));
  Serial.println(e.lastIndexOf('a'));
  String r = t;
  r.remove(-1);
  Serial.println(r);
  r.remove(1, -1);
  Serial.println(r);
  r = t;
  r.remove(1, 2);
  Serial.println(r);
  r.remove(2);
  Serial.println(r);
  Serial.println(String("ab").compareTo("abc"));
  Serial.println(String("b").compareTo("a"));
  char p[] = "a", q[] = "cat";
  Serial.println(strcmp(p, p));
  Serial.println(strcmp(p, q));
  Serial.println("#END");
}
void loop() {}
