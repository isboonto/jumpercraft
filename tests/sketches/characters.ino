// A character joined to a String stays a character; Serial.read() gives its code
// input: ABCxyz
char pick(bool a) { return a ? 'y' : 'n'; }
void setup() {
  Serial.begin(9600);
  int x = 5;
  float f = 1.5;
  char c = 'q';
  char word[] = "hey";
  String b = "b";
  Serial.println(String(x) + ',' + x);
  Serial.println(b + 'c' + 'd');
  Serial.println(b + ':' + 5);
  Serial.println(b + c + word[1] + pick(true));
  Serial.println(String(f) + ' ' + f + ';');
  Serial.println('<' + b + '>');
  String l = String(1) + ',' + 2 + ',' + 3;
  l += ',';
  l += 4;
  l += 'a' + 1;
  Serial.println(l);
  Serial.println("a: " + String(x) + ' ' + x);
  Serial.println('a' + 1);
  Serial.println((char)('a' + 1));

  while (Serial.available() < 6) {}
  Serial.println(Serial.peek());
  Serial.println(Serial.read());
  Serial.println((char)Serial.read());
  int code = Serial.read();
  Serial.println(code);
  char d = Serial.read();
  Serial.println(d);
  String s;
  s += (char)Serial.read();
  Serial.println(s);
  Serial.println(Serial.read() == 'z');
  while (Serial.read() != -1) {}
  Serial.println(Serial.read());

  // ? : with a char and a number gives a number
  Serial.println(x ? c : 0);
  Serial.println(x ? c : 'B');
  c = x ? c : 0;
  Serial.println(c);
  unsigned int u = 1;
  Serial.println(x > 9 ? u : -1);
  Serial.println("#END");
}
void loop() {}
