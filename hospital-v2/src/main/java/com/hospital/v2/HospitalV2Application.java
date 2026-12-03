package com.hospital.v2;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class HospitalV2Application {
    public static void main(String[] args) {
        SpringApplication.run(HospitalV2Application.class, args);
    }
}
